import { open, readFile, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const types = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}
const local = (file) => '/refs/' + file.split('/').map(encodeURIComponent).join('/')
const unique = (values) => [...new Set(values)]
const failure = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const missing = () => failure(404, 'Arquivo da biblioteca não encontrado.')

// Keep access narrow even if users store other documents next to the original archive.
const pages =
  /^(?:Indice\.md|(?:Analises|Piloto)\/(?:index\.html|Resumo\.md|indice\.json)|Analises\/(?:Tecnicas\.(?:html|md)|tecnicas\.json|style\.css|(?:filter|player)\.js))$/
const sheetAssets =
  /^(?:Analises|Piloto)\/(?:IG|TT|X)-G?\d+\/(?:Ficha\.(?:md|html)|analise\.json|(?:capitulos|fala|traducao-pt)\.vtt|quadros\/(?:capa|cena-\d+|tec-\d+-\d+|passo-\d+)\.jpg)$/
const movie = /^(?:TikTok|Instagram|X)\/(?:[^./\\][^/\\]*\/)*[^./\\][^/\\]*\.(?:mp4|mov|webm)$/i

async function safePath(root, file) {
  if (
    /\\|[\x00-\x1f]/.test(file) ||
    file.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw missing()
  }
  const path = join(await realpath(root), file)
  // Reject symlinks, including a link in an intermediate directory.
  if ((await realpath(path)) !== path) throw missing()
  return path
}

async function readIndex(root, file) {
  try {
    const rows = JSON.parse(await readFile(await safePath(root, file), 'utf8'))
    if (!Array.isArray(rows)) throw new SyntaxError()
    return rows
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return []
    if (err instanceof SyntaxError) throw failure(500, 'Não foi possível ler o índice ' + file + '.')
    throw err
  }
}

async function library(root) {
  const [catalog, entries, techniques] = await Promise.all([
    readIndex(root, 'catalogo.json'),
    readIndex(root, 'Analises/indice.json'),
    readIndex(root, 'Analises/tecnicas.json'),
  ])
  if (!catalog.length) {
    return {
      references: [],
      techniques: [],
      warning: 'Nenhuma referência encontrada em Refs/catalogo.json.',
    }
  }
  const indexed = new Map(entries.map((entry) => [entry.id, entry]))
  const references = catalog
    .filter((item) => movie.test(item.arquivo) && /^(IG|TT|X)-G?\d+$/.test(item.id))
    .map((item) => {
      const entry = indexed.get(item.id)
      const folder = 'Analises/' + item.id
      return {
        id: item.id,
        title: entry?.titulo ?? item.assunto,
        author: item.autor,
        platform: item.plataforma,
        duration: item.duracao_s,
        width: item.largura,
        height: item.altura,
        score: entry?.nota_execucao ?? null,
        priority: Boolean(item.formato_prioritario),
        tags: entry?.tags ?? [],
        techniques: unique(entry?.tecnicas?.map((t) => t.id) ?? []),
        language: entry?.idioma ?? '',
        codec: item.video,
        poster: entry ? local(folder + '/quadros/capa.jpg') : null,
        video: local(item.arquivo),
        sheet: entry ? local(folder + '/Ficha.html') : null,
        source: /^https:\/\//i.test(item.url) ? item.url : null,
      }
    })
  const ids = new Set(references.map((ref) => ref.id))
  const results = {
    references,
    techniques: techniques.map((t) => ({
      id: t.id,
      name: t.nome,
      family: t.familia,
      objective: t.objetivo,
      layers: t.camadas,
      logic: t.logica,
      parameters: t.parametros,
      test: t.teste,
      examples: unique(t.exemplos.map((e) => e.id).filter((id) => ids.has(id))),
      occurrences: t.exemplos.length,
      sheet: local('Analises/Tecnicas.html') + '#' + encodeURIComponent(t.id),
    })),
  }
  if (
    !techniques.length ||
    references.some((ref) => !ref.sheet) ||
    catalog.length !== references.length
  ) {
    results.warning = 'Parte dos itens ou das análises está indisponível. Verifique os índices em Refs.'
  }
  return results
}

// One byte range per request, including open-ended and suffix requests from media players.
function rangeFor(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2]) || !size) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end ? { start, end } : null
}

async function asset(root, file, req, res) {
  if (!pages.test(file) && !sheetAssets.test(file)) {
    if (!movie.test(file)) throw missing()
    const catalog = await readIndex(root, 'catalogo.json')
    if (!catalog.some((row) => row.arquivo === file)) throw missing()
  }

  const path = await safePath(root, file)
  if (file.endsWith('.html')) {
    // Older pilot pages have inline controls. No analysis page needs network access.
    const scripts = file.startsWith('Piloto/') ? "'unsafe-inline'" : "'self'"
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src " +
        scripts +
        "; media-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    )
  }
  return serveMedia(req, res, path)
}

// Called only after the library or transcoder validates the absolute file path.
export async function serveMedia(req, res, file) {
  const ext = extname(file).toLowerCase()
  if (!types[ext]) throw missing()
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw missing()
    const { size } = stat
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', types[ext])
    res.setHeader('Cache-Control', ext === '.jpg' ? 'private, max-age=600' : 'private, no-cache')
    res.setHeader('Last-Modified', stat.mtime.toUTCString())
    const requested = req.headers.range
    const range = requested ? rangeFor(requested, size) : null
    if (requested && !range) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size, 'Content-Length': 0 })
      res.end()
      return
    }
    if (range) {
      res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + size)
    }
    res.setHeader('Content-Length', range ? range.end - range.start + 1 : size)
    res.writeHead(range ? 206 : 200)
    if (req.method === 'HEAD' || !size) return res.end()

    try {
      await pipeline(handle.createReadStream({ ...range, autoClose: false }), res)
    } catch (err) {
      // Browsers cancel an in-flight stream when scrubbing to another point.
      if (!['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'].includes(err.code)) throw err
    }
  } finally {
    await handle.close()
  }
}

export function createReferences(baseDir) {
  const handler = async (req, res, url) => {
    const { pathname } = url
    if (pathname !== '/api/library' && !pathname.startsWith('/refs/')) return false
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      throw failure(405, 'A biblioteca de referências é somente para leitura.')
    }
    if (pathname === '/api/library') {
      const body = JSON.stringify(await library(baseDir))
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
      return true
    }
    try {
      await asset(baseDir, decodeURIComponent(pathname.slice('/refs/'.length)), req, res)
    } catch (err) {
      if (err instanceof URIError) throw failure(400, 'Endereço de arquivo inválido.')
      if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(err.code)) throw missing()
      throw err
    }
    return true
  }
  handler.videoPath = async (id) => {
    const catalog = await readIndex(baseDir, 'catalogo.json')
    const entry = catalog.find((row) => row.id === id)
    if (!entry || !movie.test(entry.arquivo)) throw missing()
    try {
      const path = await safePath(baseDir, entry.arquivo)
      if (!(await stat(path)).isFile()) throw missing()
      return path
    } catch (err) {
      if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(err.code)) throw missing()
      throw err
    }
  }
  return handler
}
