import { createHash, createHmac, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const route = new RegExp(
  '^(/api/preview/(?:demo|(' +
    uuid +
    ')/(' +
    uuid +
    ')(?:/versions/(' +
    uuid +
    '))?))/(manifest|files/(.*))$',
)
const folder = new RegExp('^[a-z0-9-]+--(' + uuid + ')$')
const images = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
}
const videos = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4' }
const sounds = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
}
const visuals = {
  ...images,
  ...videos,
  html: 'text/html',
  htm: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
}
// Local compiled outputs and assets only. No serving the enclosing video folder.
const types = {
  ...visuals,
  ...sounds,
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  vtt: 'text/vtt',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'model/obj',
  mtl: 'model/mtl',
  ktx2: 'image/ktx2',
  exr: 'image/x-exr',
  hdr: 'image/vnd.radiance',
  bin: 'application/octet-stream',
  glsl: 'text/plain',
  wgsl: 'text/plain',
  vert: 'text/plain',
  frag: 'text/plain',
  lottie: 'application/zip',
}
const extension = (file) => extname(file).slice(1).toLowerCase()
const allowed = (file, list = types) => Object.hasOwn(list, extension(file))
const safeName = (name) => !!name && !name.startsWith('.') && !/[\\/:?#\x00-\x1f\x7f]/.test(name)
const maxFiles = 2000
const maxDepth = 24
const maxManifest = 1024 * 1024
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
const problem = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const invalid = (message) => problem(422, message)
const missing = () => problem(404, 'Arquivo de prévia não encontrado.')

async function directory(dir, optional = false) {
  const stat = await lstat(dir).catch((error) => {
    if (!optional || error.code !== 'ENOENT') throw error
  })
  if (!stat) return false
  if (!stat.isDirectory())
    throw problem(409, 'A pasta da prévia é inválida ou está vinculada por um link simbólico.')
  return true
}

export async function projectFolder(dir, id) {
  await directory(dir)
  const names = (await readdir(dir)).filter((name) => folder.exec(name)?.[1] === id)
  if (!names.length) throw problem(404, 'Canal ou vídeo não encontrado.')
  if (names.length !== 1) throw problem(409, 'Identificador de projeto duplicado.')
  const path = join(dir, names[0])
  await directory(path)
  return path
}

export function isNarrationName(file) {
  return (
    /^(?:narracao|narração|narration)\.[a-z0-9]+$/i.test(file.normalize('NFC')) && allowed(file, sounds)
  )
}

export function isMusicName(file) {
  return (
    /^(?:music|soundtrack|musica|música|trilha)\.[a-z0-9]+$/i.test(file.normalize('NFC')) &&
    allowed(file, sounds)
  )
}

export async function projectPreview(base, channel, video) {
  const channelPath = await projectFolder(resolve(base), channel)
  const videoPath = await projectFolder(join(channelPath, 'videos'), video)
  return join(videoPath, 'preview')
}

// Only this named input can cross the preview boundary. The demo and saved versions
// are always self-contained and must never see the current video's recording.
export async function recording(root) {
  const matches = (await readdir(dirname(root))).filter(
    (file) => /^narration\./i.test(file) && isNarrationName(file),
  )
  if (matches.length > 1) throw invalid('Mantenha uma única narração na pasta do vídeo.')
  const name = matches[0]
  if (!name) return null
  const path = join(dirname(root), name)
  const stat = await lstat(path, { bigint: true })
  if (!stat.isFile() || stat.nlink !== 1n) throw invalid('Use uma narração local sem vínculos.')
  return { name, path, stat }
}

// Hash metadata rather than large media files. A rename, edit, addition or removal
// of any publicly addressable dependency changes the revision of the live preview.
export async function inventory(root, live = false) {
  const items = new Map()
  let directories = 0
  async function visit(relative, depth) {
    if (++directories > maxFiles || depth > maxDepth)
      throw invalid('Há pastas demais na prévia. Mantenha somente arquivos de reprodução.')
    const dir = join(root, relative)
    const entries = await readdir(dir, { withFileTypes: true })
    const paths = []
    for (const entry of entries) {
      if (!safeName(entry.name)) continue
      const file = relative + entry.name
      if (entry.isSymbolicLink()) throw invalid('Remova os links simbólicos da pasta de prévia.')
      if (entry.isDirectory()) await visit(file + '/', depth + 1)
      else if (entry.isFile() && allowed(file)) paths.push(file)
      if (items.size + paths.length > maxFiles)
        throw invalid('A prévia aceita até 2.000 arquivos públicos por vídeo.')
    }
    for (let offset = 0; offset < paths.length; offset += 32) {
      await Promise.all(
        paths.slice(offset, offset + 32).map(async (file) => {
          const stat = await lstat(join(root, file), { bigint: true })
          if (!stat.isFile() || stat.nlink !== 1n)
            throw invalid('A prévia aceita apenas arquivos locais sem vínculos.')
          items.set(file, [stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':'))
        }),
      )
    }
  }
  if (await directory(root, true)) await visit('', 0)
  const voice = live ? await recording(root) : null
  if (voice) {
    if ([...items.keys()].some(isNarrationName))
      throw invalid('Há duas narrações. Confira a pasta do vídeo e preview/.')
    const { stat, name } = voice
    items.set(name, [stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':'))
  }
  if (items.size > maxFiles) throw invalid('A prévia aceita até 2.000 arquivos públicos por vídeo.')
  const files = [...items.keys()].sort()
  const hash = createHash('sha256')
  for (const file of files) hash.update(file + '\0' + items.get(file) + '\n')
  return { files, items, revision: hash.digest('hex').slice(0, 24), voice }
}

async function manifestFile(path) {
  const handle = await open(path, readFlags)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxManifest)
      throw invalid('Use um manifest.json local de até 1 MB.')
    const json = JSON.parse((await handle.readFile('utf8')).replace(/^\uFEFF/, ''))
    if (!json || typeof json !== 'object' || Array.isArray(json))
      throw invalid('O manifest.json deve conter um objeto.')
    return json
  } catch (error) {
    if (error instanceof SyntaxError)
      throw invalid(
        'O manifest.json está incompleto ou contém JSON inválido. Aguardando a próxima alteração.',
      )
    throw error
  } finally {
    await handle.close()
  }
}

const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 24)

// Music and effects are separate files placed on the timeline. The voice keeps its own field
// because it sets the duration of the whole video.
function soundtrack(list, music) {
  if (list === undefined)
    return music ? [{ kind: 'music', title: 'Música', src: music, start: 0, volume: 1 }] : []
  if (list === null) return []
  if (!Array.isArray(list) || list.length > 400)
    throw invalid('Use uma lista com até 400 faixas em audio no manifest.json.')
  return list.map((clip, index) => {
    const label = 'faixa de áudio ' + (index + 1)
    if (!clip || typeof clip !== 'object' || Array.isArray(clip))
      throw invalid('Definição inválida na ' + label + '.')
    const { kind = 'effect', src, start = 0, volume = 1, duration, fadeIn = 0, fadeOut = 0 } = clip
    const title =
      clip.title ??
      String(src)
        .split('/')
        .at(-1)
        .replace(/\.\w+$/, '')
    if (!['music', 'effect'].includes(kind))
      throw invalid('Use music ou effect em kind da ' + label + '.')
    if (typeof title !== 'string' || !title.trim()) throw invalid('Título inválido na ' + label + '.')
    const seconds = [start, fadeIn, fadeOut, ...(duration == null ? [] : [duration])]
    if (seconds.some((n) => !Number.isFinite(n) || n < 0 || n > 86400) || duration === 0)
      throw invalid('Revise os tempos da ' + label + '. Use segundos a partir de zero.')
    if (!Number.isFinite(volume) || volume < 0 || volume > 1)
      throw invalid('Use volume entre 0 e 1 na ' + label + '.')
    return {
      kind,
      title: title.trim(),
      src,
      start,
      volume,
      ...(duration != null && { duration }),
      ...(fadeIn && { fadeIn }),
      ...(fadeOut && { fadeOut }),
    }
  })
}

function detectScene(files) {
  const choices = [
    'index.html',
    'index.htm',
    'scene.js',
    'scene.mjs',
    'cena.js',
    'cena.mjs',
    'video.mp4',
    'video.webm',
    'video.mov',
    'video.m4v',
  ]
  const root = files.filter((file) => !file.includes('/'))
  const src =
    choices.map((name) => root.find((file) => file.toLowerCase() === name)).find(Boolean) ??
    root.find((file) => allowed(file, images))
  return src ? [{ title: 'Cena 1', start: 0, src }] : []
}

// A native render can arrive without any Studio-specific integration. Probe once
// per changed file, never on every preview heartbeat. A partial write may fail.
const probed = new Map()
async function nativeTiming(path, signature) {
  if (probed.get(path)?.signature === signature) return probed.get(path).value
  const value = import('./render.mjs')
    .then(async ({ probe }) => {
      const streams = await probe(path)
      const stream = streams.find((s) => s.codec_type === 'video')
      if (!stream) return {}
      const [n, d] = stream.avg_frame_rate.split('/').map(Number)
      const fps = n / d
      if (!Number.isFinite(fps) || fps < 1 || fps > 240) return {}
      const duration = Number(stream.nb_frames) / fps || Number(stream.duration)
      const audio = streams.find((s) => s.codec_type === 'audio')
      const hasMix =
        streams.length === 2 &&
        audio?.codec_name === 'aac' &&
        Math.abs(Number(audio.start_time ?? 0)) < 0.001 &&
        Math.abs(Number(audio.duration) - duration) <= 1 / fps
      return { fps, duration: duration > 0 && duration <= 86400 ? duration : undefined, hasMix }
    })
    .catch(() => ({}))
  if (probed.size >= 128) probed.delete(probed.keys().next().value)
  probed.set(path, { signature, value })
  return value
}
export async function manifest(root, assetBase, live = false) {
  const { files, items, revision } = await inventory(root, live)
  // macOS can present accent marks in decomposed form in directory listings.
  const lookup = new Map(files.map((file) => [file.normalize('NFC'), file]))
  const name = files.find((file) => file.toLowerCase() === 'manifest.json')
  const config = name ? await manifestFile(join(root, name)) : {}
  const fps = config.fps === undefined ? 30 : config.fps
  if (!Number.isFinite(fps) || fps < 1 || fps > 240)
    throw invalid('Informe fps entre 1 e 240 no manifest.json.')
  function asset(file, formats, label) {
    if (
      typeof file !== 'string' ||
      !allowed(file, formats) ||
      file.split('/').some((part) => !safeName(part))
    )
      throw invalid(
        'Caminho ou formato inválido em ' + label + '. Use um arquivo local da pasta preview.',
      )
    const actual = lookup.get(file.normalize('NFC'))
    if (!actual) throw invalid('Arquivo ausente em ' + label + ' (' + file + ').')
    return actual
  }
  const narration =
    config.narration === undefined
      ? (files.find(isNarrationName) ?? null)
      : config.narration === null
        ? null
        : asset(config.narration, sounds, 'narration')
  const scenes = config.scenes === undefined ? detectScene(files) : config.scenes
  if (!Array.isArray(scenes) || scenes.length > maxFiles)
    throw invalid('Use uma lista com até 2.000 cenas em scenes.')
  const normalized = scenes.map((scene, index) => {
    const label = 'cena ' + (index + 1)
    if (!scene || typeof scene !== 'object' || Array.isArray(scene))
      throw invalid('Definição inválida na ' + label + '.')
    const { start, src, poster, frames } = scene
    if (frames != null && !Array.isArray(frames))
      throw invalid('Use uma lista de miniaturas em frames da ' + label + '.')
    if (
      !Number.isFinite(start) ||
      start < 0 ||
      start >= 86400 ||
      (index === 0 ? start !== 0 : start <= scenes[index - 1].start)
    ) {
      throw invalid(
        'Revise o início da ' +
          label +
          '. A primeira cena começa em 0 e as demais em segundos crescentes.',
      )
    }
    const title = scene.title === undefined ? 'Cena ' + (index + 1) : scene.title
    if (typeof title !== 'string' || !title.trim()) throw invalid('Título inválido na ' + label + '.')
    return {
      title: title.trim(),
      start,
      src: asset(src, visuals, label),
      ...(poster == null ? {} : { poster: asset(poster, images, 'capa da ' + label) }),
      ...(frames == null
        ? {}
        : { frames: frames.map((frame) => asset(frame, images, 'miniatura da ' + label)) }),
    }
  })
  const tracks = soundtrack(config.audio, files.find(isMusicName)).map((clip, index) => {
    const src = asset(clip.src, sounds, 'faixa de áudio ' + (index + 1))
    return { ...clip, src, revision: digest(src + '\0' + items.get(src)) }
  })
  const single = normalized.length === 1 && normalized[0].src
  const native =
    single && allowed(single, videos) && (config.fps === undefined || !config.scenes)
      ? await nativeTiming(join(root, single), items.get(single))
      : {}
  // A finished, standalone MP4 may include the author's final mix. Never
  // mix it on top of a voice or infer audio from a multi-scene edit.
  const embeddedAudio =
    !config.scenes &&
    !narration &&
    config.narration === undefined &&
    native.hasMix &&
    native.duration &&
    /\.mp4$/i.test(single)
      ? single
      : null
  const sound = narration || embeddedAudio
  const audioRevision = sound ? digest(sound + '\0' + items.get(sound)) : null
  return {
    fps: config.fps ?? native.fps ?? fps,
    ...(!config.scenes && native.duration ? { nativeDuration: native.duration } : {}),
    narration,
    ...(embeddedAudio ? { embeddedAudio } : {}),
    scenes: normalized,
    tracks,
    files: files
      .slice(0, 500)
      .map((path) => ({ path, size: Number(items.get(path).split(':').at(-1)) })),
    revision,
    audioRevision,
    assetBase,
  }
}

function range(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header)
  if (!match || (!match[1] && !match[2]) || !size) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end ? { start, end } : null
}

async function sendFile(root, encoded, req, res, baseUrl) {
  const parts = encoded.split('/').map(decodeURIComponent)
  const last = parts.at(-1)
  if (parts.length > maxDepth + 1 || !parts.every(safeName) || !allowed(last)) throw missing()
  await directory(root)
  let dir = root
  for (const part of parts.slice(0, -1)) {
    dir = join(dir, part)
    await directory(dir)
  }
  const file = join(dir, last)
  const before = await lstat(file)
  if (!before.isFile() || before.nlink !== 1) throw missing()
  const handle = await open(file, readFlags)
  try {
    const stat = await handle.stat()
    if (stat.ino !== before.ino || stat.dev !== before.dev || !stat.isFile() || stat.nlink !== 1)
      throw missing()
    const type = types[extension(file)]
    res.setHeader(
      'Content-Type',
      type + (/^(text\/|image\/svg|application\/json)/.test(type) ? '; charset=utf-8' : ''),
    )
    const ref = baseUrl.href
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors " +
        baseUrl.origin +
        "; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: " +
        ref +
        "; style-src 'unsafe-inline' " +
        ref +
        '; img-src data: blob: ' +
        ref +
        '; font-src data: ' +
        ref +
        '; media-src blob: ' +
        ref +
        '; connect-src ' +
        ref +
        '; worker-src blob: ' +
        ref,
    )
    res.setHeader('Accept-Ranges', 'bytes')
    const requested = req.headers.range
    const partial = requested ? range(requested.trim(), stat.size) : null
    if (requested && !partial) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size, 'Content-Length': 0 })
      return res.end()
    }
    if (partial)
      res.setHeader('Content-Range', 'bytes ' + partial.start + '-' + partial.end + '/' + stat.size)
    res.setHeader('Content-Length', partial ? partial.end - partial.start + 1 : stat.size)
    res.writeHead(partial ? 206 : 200)
    if (req.method === 'HEAD' || !stat.size) return res.end()
    try {
      await pipeline(handle.createReadStream({ ...partial, autoClose: false }), res)
    } catch (err) {
      if (!['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'].includes(err.code)) throw err
    }
  } finally {
    await handle.close()
  }
}

export function createPreview({ channelsPath, demoPath }) {
  // Only the same-origin editor gets the manifest. Its sandboxed renderer can
  // import relative dependencies using this per-project, per-process capability.
  const secret = randomBytes(32)
  return async function preview(req, res, url) {
    const match = route.exec(url.pathname)
    if (!match) return false
    if (!['GET', 'HEAD'].includes(req.method)) throw problem(405, 'A prévia é somente para leitura.')
    const [, base, channel, video, version, action, path] = match
    const token = '~' + createHmac('sha256', secret).update(base).digest('hex').slice(0, 32) + '/'
    const assetBase = base + '/files/' + token
    const origin = req.headers.origin
    const opaque =
      origin === 'null' || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])
    const authenticated = path?.startsWith(token)
    if ((origin && origin !== 'null' && origin !== url.origin) || (opaque && !authenticated))
      throw problem(403, 'Origem inválida para esta prévia.')
    if (authenticated) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
      res.setHeader('Vary', 'Origin')
      if (origin === 'null') res.setHeader('Access-Control-Allow-Origin', 'null')
    } else res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      let root = channel
        ? await projectPreview(resolve(channelsPath), channel, video)
        : resolve(demoPath)
      if (version) {
        const archive = resolve(root, '..', 'versions')
        await directory(archive)
        await directory(join(archive, version))
        root = join(archive, version, 'preview')
      }
      const live = !!channel && !version
      if (action === 'manifest') {
        const data = JSON.stringify(await manifest(root, assetBase, live))
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(data),
        })
        res.end(req.method === 'HEAD' ? undefined : data)
      } else {
        if (path.startsWith('~') && !authenticated) throw missing()
        const file = authenticated ? path.slice(token.length) : path
        const name = decodeURIComponent(file)
        const original = live && isNarrationName(name) && (await recording(root))?.name === name
        await sendFile(original ? dirname(root) : root, file, req, res, new URL(assetBase, url))
      }
      return true
    } catch (error) {
      if (error instanceof URIError) throw problem(400, 'Endereço de prévia inválido.')
      if (['ENOENT', 'ELOOP', 'ENOTDIR', 'ENAMETOOLONG'].includes(error.code)) throw missing()
      if (['EACCES', 'EPERM'].includes(error.code))
        throw problem(403, 'Não foi possível ler os arquivos da prévia.')
      throw error
    }
  }
}
