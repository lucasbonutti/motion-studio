import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { prepareChannelSkill } from './production.mjs'

const channel = {
  file: 'channel.json',
  label: 'name',
  defaults: { description: '', language: 'Português', color: '#8b5cf6', archived: false },
}
const video = {
  file: 'video.json',
  label: 'title',
  defaults: { description: '', status: 'draft', format: '9:16', duration: 70, archived: false },
}
export const folderName = /^[a-z0-9-]+--([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
export const legacyStatuses = new Map(
  Object.entries({
    Rascunho: 'draft',
    Storyboard: 'storyboard',
    'Em produção': 'production',
    'Em revisão': 'review',
    Concluído: 'completed',
  }),
)
const limit = 65536

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode })
}

function text(value, label, max, required = true) {
  if (
    typeof value !== 'string' ||
    value.includes('\0') ||
    value.length > max ||
    (required && !value.trim())
  ) {
    fail(400, `${label} deve conter ${required ? 'de 1 a' : 'até'} ${max} caracteres.`)
  }
  return value.trim()
}

function validate(type, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) {
    fail(400, 'Informe os dados do cadastro.')
  }
  for (const key of Object.keys(input)) {
    if (key !== type.label && !Object.hasOwn(type.defaults, key))
      fail(400, 'Campo desconhecido ou protegido.')
  }
  const fields = { ...input }
  if ('name' in fields) fields.name = text(fields.name, 'O nome do canal', 160)
  if ('title' in fields) fields.title = text(fields.title, 'O título', 160)
  if ('description' in fields) fields.description = text(fields.description, 'A descrição', 5000, false)
  if ('language' in fields) fields.language = text(fields.language, 'O idioma', 80)
  if ('color' in fields && (typeof fields.color !== 'string' || !/^#[a-f\d]{6}$/i.test(fields.color))) {
    fail(400, 'A cor deve usar o formato #RRGGBB.')
  }
  if ('archived' in fields && typeof fields.archived !== 'boolean')
    fail(400, 'Valor de arquivamento inválido.')
  if (
    'status' in fields &&
    !['draft', 'storyboard', 'production', 'review', 'completed'].includes(fields.status)
  ) {
    fail(400, 'Status de vídeo inválido.')
  }
  if ('format' in fields && !['9:16', '16:9', '1:1'].includes(fields.format))
    fail(400, 'Formato de vídeo inválido.')
  if (
    'duration' in fields &&
    (!Number.isInteger(fields.duration) || fields.duration < 1 || fields.duration > 86400)
  ) {
    fail(400, 'A duração deve ser de 1 a 86.400 segundos inteiros.')
  }
  return fields
}

export async function readBody(req) {
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit) fail(413, 'Dados de cadastro muito grandes.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail(400, 'JSON inválido.')
  }
}

async function directory(path, optional = false) {
  const info = await lstat(path).catch((error) => {
    if (!optional || error.code !== 'ENOENT') throw error
  })
  if (!info) return false
  if (!info.isDirectory()) fail(409, 'Pasta de projeto inválida ou vinculada por link simbólico.')
  return true
}

// Only server-created directory names participate. Request parameters never become filesystem paths.
async function listFolders(parent) {
  const entries = new Map()
  for (const name of await readdir(parent)) {
    const id = folderName.exec(name)?.[1]
    if (!id) continue
    if (entries.has(id)) fail(409, 'Há duas pastas com o mesmo identificador.')
    const dir = join(parent, name)
    await directory(dir)
    entries.set(id, { id, dir })
  }
  return entries
}

async function findFolder(parent, id) {
  return (await listFolders(parent)).get(id) ?? fail(404, 'Canal ou vídeo não encontrado.')
}

async function readRecord(type, { dir, id }) {
  const path = join(dir, type.file)
  const info = await lstat(path)
  if (!info.isFile() || info.size > limit) fail(409, `Arquivo ${type.file} inválido ou vinculado.`)
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const { id: storedId, createdAt, updatedAt, ...fields } = JSON.parse(await handle.readFile('utf8'))
    if (
      storedId !== id ||
      !Number.isFinite(Date.parse(createdAt)) ||
      !Number.isFinite(Date.parse(updatedAt)) ||
      !fields[type.label] ||
      !Object.keys(type.defaults).every((key) => Object.hasOwn(fields, key))
    ) {
      throw new Error('Invalid record')
    }
    if (type === video) fields.status = legacyStatuses.get(fields.status) ?? fields.status
    return { id, createdAt, updatedAt, ...validate(type, fields) }
  } catch {
    fail(409, `Verifique o arquivo ${type.file} do registro ${id}. Nenhum dado foi sobrescrito.`)
  } finally {
    await handle.close()
  }
}

export function readVideo(dir, id) {
  return readRecord(video, { dir, id })
}

async function save(dir, type, record) {
  const temporary = join(dir, `.${type.file}.${randomUUID()}`)
  try {
    await writeFile(temporary, JSON.stringify(record, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    await rename(temporary, join(dir, type.file))
  } finally {
    await rm(temporary, { force: true })
  }
}

export const videoFolders = ['assets', 'storyboard', 'preview', 'review', 'versions', 'exports']

async function create(parent, type, fields) {
  const id = randomUUID()
  const now = new Date().toISOString()
  const slug =
    fields[type.label]
      .normalize('NFKD')
      .toLowerCase()
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 54)
      .replace(/^-|-$/g, '') || (type === channel ? 'channel' : 'video')
  const dir = join(parent, `${slug}--${id}`)
  // Publish a new folder only when all its required files exist.
  const staging = await mkdtemp(join(parent, '.new-'))
  try {
    const folders = type === channel ? ['videos'] : videoFolders
    for (const folder of folders) await mkdir(join(staging, folder))
    await save(staging, type, { id, ...type.defaults, ...fields, createdAt: now, updatedAt: now })
    if (type === channel) await prepareChannelSkill(staging, id)
    await rename(staging, dir)
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    throw error
  }
  return { id, dir }
}

export function respond(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}

export function createProjects(baseDir) {
  const root = resolve(baseDir)
  // Serialize local mutations so two partial edits cannot overwrite each other's changes.
  let queue = Promise.resolve()

  async function present(type, folder) {
    const result = { ...(await readRecord(type, folder)), path: relative(root, folder.dir) }
    if (type === channel) {
      const videosDir = join(folder.dir, 'videos')
      await directory(videosDir)
      result.videos = await list(videosDir, video)
      if (result.videos[0]?.updatedAt > result.updatedAt) result.updatedAt = result.videos[0].updatedAt
    }
    return result
  }

  async function list(parent, type) {
    const records = []
    for (const entry of (await listFolders(parent)).values()) records.push(await present(type, entry))
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async function mutate(type, channelId, id, fields) {
    if (!id && !fields[type.label])
      fail(400, type === channel ? 'Informe o nome do canal.' : 'Informe o título do vídeo.')
    if (!(await directory(root, true))) {
      if (id || type === video) fail(404, 'Canal não encontrado.')
      await mkdir(root, { mode: 0o700 })
    }
    let parent = root
    if (type === video) {
      const owner = await findFolder(root, channelId)
      await readRecord(channel, owner)
      parent = join(owner.dir, 'videos')
      await directory(parent)
    }
    if (!id) return present(type, await create(parent, type, fields))
    const folder = await findFolder(parent, id)
    const current = await present(type, folder)
    const updatedAt = new Date().toISOString()
    const { videos, path, ...record } = current
    await save(folder.dir, type, { ...record, ...fields, updatedAt })
    return { ...current, ...fields, updatedAt }
  }

  return async function projects(req, res, url) {
    const match = /^\/api\/channels(?:\/([^/]+)(?:\/(videos)(?:\/([^/]+))?)?)?\/?$/.exec(url.pathname)
    if (!match) return false
    const [, channelId, isVideo, videoId] = match
    const type = isVideo ? video : channel
    const id = isVideo ? videoId : channelId
    try {
      if (req.method === 'GET' && !channelId) {
        respond(res, 200, (await directory(root, true)) ? await list(root, channel) : [])
      } else {
        if (req.method !== (id ? 'PATCH' : 'POST')) fail(405, 'Método não permitido.')
        const fields = validate(type, await readBody(req))
        const task = queue.then(() => mutate(type, channelId, id, fields))
        queue = task.catch(() => {})
        respond(res, id ? 200 : 201, await task)
      }
    } catch (error) {
      if (!error.statusCode) console.error('Channels:', error)
      respond(res, error.statusCode || 500, {
        error: error.statusCode
          ? error.message
          : 'Não foi possível acessar os arquivos de canais no Mac.',
      })
    }
    return true
  }
}
