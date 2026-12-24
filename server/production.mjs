import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectFolder } from './preview.mjs'

const starterPath = fileURLToPath(new URL('../skills/novo-canal/SKILL.md', import.meta.url))
const previewGuide = fileURLToPath(new URL('../docs/previa.md', import.meta.url))
const imageTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
}
const hash = (data) => createHash('sha256').update(data).digest('hex')
const maxText = 1024 * 1024
const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode })
}

async function directory(dir, create = false) {
  if (create)
    await mkdir(dir, { mode: 0o700 }).catch((e) => {
      if (e.code !== 'EEXIST') throw e
    })
  const stat = await lstat(dir).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!stat) return false
  if (!stat.isDirectory()) fail(409, 'Use uma pasta local sem links simbólicos.')
  return true
}

function validate(stat, limit = maxText) {
  if (!stat.isFile() || Number(stat.nlink) !== 1) fail(409, 'Use arquivos locais sem vínculos.')
  if (Number(stat.size) > limit) fail(413, 'O arquivo é grande demais para a prévia.')
}

async function readText(path) {
  const stat = await lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!stat) return null
  validate(stat)
  const f = await open(path, flags)
  try {
    validate(await f.stat())
    return await f.readFile('utf8')
  } finally {
    await f.close()
  }
}

async function replace(path, value, original) {
  if (Buffer.byteLength(value) > maxText) fail(413, 'Use um texto de até 1 MB.')
  const file = path + '.' + randomUUID()
  try {
    await writeFile(file, value, { flag: 'wx', mode: 0o600, flush: true })
    if ((await readText(path)) !== original) fail(409, 'O arquivo mudou. Atualize antes de salvar.')
    await rename(file, path)
  } finally {
    await unlink(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
  }
}

function header(id) {
  return (
    '---\nname: identidade\ndescription: Identidade visual aprovada para produzir vídeos do canal ' +
    id +
    ' no Motion Studio.\n---\n\n'
  )
}

// This is also used before publishing a new channel. A pre-existing skill is never replaced.
export async function prepareChannelSkill(dir, id) {
  const folder = join(dir, 'identidade')
  await directory(folder, true)
  const path = join(folder, 'SKILL.md')
  await writeFile(path, header(id), { flag: 'wx', mode: 0o600 }).catch((e) => {
    if (e.code !== 'EEXIST') throw e
  })
}

async function identity(dir, id) {
  const folder = join(dir, 'identidade')
  const path = join(folder, 'SKILL.md')
  const original = (await directory(folder)) ? await readText(path) : null
  const front = original?.match(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0]
  return {
    original,
    prefix: front ? front + '\n' : header(id),
    data: {
      starterPath,
      skillPath: path,
      identity: original?.slice(front?.length || 0).trim() || '',
      version: original === null ? null : hash(original),
    },
  }
}

const imageSize = 32 * 1024 * 1024
const compare = new Intl.Collator('pt-BR', { numeric: true })
function stamp(stat) {
  return [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}

async function scan(dir) {
  const images = []
  if (await directory(dir)) {
    const names = (await readdir(dir))
      .filter((name) => !name.startsWith('.') && Object.hasOwn(imageTypes, extname(name).toLowerCase()))
      .sort(compare.compare)
    if (names.length > 200) fail(413, 'Use até 200 imagens em cada storyboard.')
    for (const name of names) {
      const stat = await lstat(join(dir, name), { bigint: true })
      validate(stat, imageSize)
      images.push({ name, stamp: stamp(stat) })
    }
  }
  return { images, revision: hash(JSON.stringify(images)) }
}

async function sendImage(res, dir, board, index, revision) {
  const item = board.images[index]
  if (!item || board.revision !== revision) fail(404, 'Imagem desatualizada. Atualize o storyboard.')
  const file = await open(join(dir, item.name), flags)
  try {
    const stat = await file.stat({ bigint: true })
    validate(stat, imageSize)
    if (stamp(stat) !== item.stamp) fail(409, 'A imagem mudou. Atualize o storyboard.')
    const bytes = await file.readFile()
    res.writeHead(200, {
      'Content-Type': imageTypes[extname(item.name).toLowerCase()],
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-cache',
    })
    res.end(bytes)
  } finally {
    await file.close()
  }
}

function changed() {
  fail(409, 'A versão mudou. Atualize a página e confira o conteúdo antes de continuar.')
}

async function getRequest(req) {
  const parts = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > maxText) fail(413, 'O texto ultrapassa 1 MB.')
    parts.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(parts).toString())
    if (typeof data?.action === 'string') return data
  } catch {
    /* handled below */
  }
  fail(400, 'Pedido de produção inválido.')
}

function saveText(input, version) {
  if (typeof input.text !== 'string' || input.text.includes('\0')) fail(400, 'Texto inválido.')
  if (input.version !== version) changed()
  return input.text.trim()
}

async function project(dir, url, input, res, channel, video, image) {
  const owner = await projectFolder(dir, channel)
  const target = video ? await projectFolder(join(owner, 'videos'), video) : null
  if (image !== undefined) {
    const folder = join(target, 'storyboard')
    return sendImage(res, folder, await scan(folder), Number(image), url.searchParams.get('v'))
  }
  if (input?.action === 'prepare') {
    await prepareChannelSkill(owner, channel)
    if (target) await directory(join(target, 'storyboard'), true)
  }
  let skill = await identity(owner, channel)
  if (!target) {
    if (input?.action === 'identity') {
      const text = saveText(input, skill.data.version)
      await directory(join(owner, 'identidade'), true)
      await replace(skill.data.skillPath, skill.prefix + text + '\n', skill.original)
      skill = await identity(owner, channel)
    } else if (input && input.action !== 'prepare') fail(400, 'Escolha uma ação de canal.')
    return skill.data
  }
  const folder = join(target, 'storyboard')
  const scriptPath = join(target, 'roteiro.txt')
  const receipt = join(target, 'storyboard-aprovacao.json')
  const board = await scan(folder)
  let script = await readText(scriptPath)
  const raw = await readText(receipt)
  let decision = null
  if (raw !== null) {
    try {
      decision = JSON.parse(raw)
    } catch {
      fail(409, 'Revise o arquivo de aprovação do storyboard.')
    }
    if (
      typeof decision?.revision !== 'string' ||
      (decision.approvedAt !== null && !Number.isFinite(Date.parse(decision.approvedAt)))
    )
      fail(409, 'Revise o arquivo de aprovação do storyboard.')
  }
  if (input?.action === 'script') {
    const text = saveText(input, script === null ? null : hash(script))
    await replace(scriptPath, text, script)
    script = text
  } else if (input?.action === 'approve' || input?.action === 'reopen') {
    if (input.revision !== board.revision) changed()
    if (!board.images.length) fail(400, 'Aguarde a primeira imagem do storyboard.')
    decision = {
      revision: board.revision,
      approvedAt: input.action === 'approve' ? new Date().toISOString() : null,
      images: board.images.map((i) => i.name),
    }
    await replace(receipt, JSON.stringify(decision, null, 2) + '\n', raw)
  } else if (input && input.action !== 'prepare') fail(400, 'Escolha uma ação de vídeo.')
  return {
    skillPath: skill.data.skillPath,
    hasIdentity: !!skill.data.identity,
    workspace: target,
    previewGuide,
    folder,
    script: script ?? '',
    scriptVersion: script === null ? null : hash(script),
    images: board.images.map(({ name }, index) => ({
      name,
      src: url.pathname + '/images/' + index + '?v=' + board.revision,
    })),
    revision: board.revision,
    approvedAt: decision?.revision === board.revision ? decision.approvedAt : null,
    changed: !!decision?.approvedAt && decision.revision !== board.revision,
  }
}

export function createProduction(channelsPath) {
  const root = resolve(channelsPath)
  let queue = Promise.resolve()
  return async function production(req, res, url) {
    const match = /^\/api\/production\/([^/]+)(?:\/([^/]+)(?:\/images\/(\d+))?)?$/.exec(url.pathname)
    if (!match) return false
    const [, channel, video, image] = match
    const post = req.method === 'POST'
    if (req.method !== 'GET' && (!post || image !== undefined)) fail(405, 'Método não permitido.')
    const input = post ? await getRequest(req) : null
    const run = () => project(root, url, input, res, channel, video, image)
    const result = post ? queue.then(run) : run()
    if (post) queue = result.catch(() => {})
    const data = await result
    if (data) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    return true
  }
}
