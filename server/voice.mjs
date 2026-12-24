import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, unlink } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { projectPreview, isNarrationName } from './preview.mjs'

const maxBytes = 200 * 1024 * 1024
const formats = new Set(['wav', 'mp3', 'm4a', 'ogg'])
const existing = 'Já existe uma narração. Confira a pasta do vídeo e preview/ antes de adicionar outra.'
const invalid = 'Escolha um arquivo de áudio válido em WAV, MP3, M4A ou OGG.'
const tooLarge = 'O tamanho máximo da narração é 200 MB.'

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode })
}

async function ensureDir(path) {
  if (!(await lstat(path)).isDirectory())
    fail(409, 'Pasta de projeto inválida ou vinculada por link simbólico.')
  return path
}

async function ensureFree(dir) {
  await ensureDir(dir)
  const entries = await readdir(dir)
  if (entries.some(isNarrationName) || (await readdir(dirname(dir))).some(isNarrationName))
    fail(409, existing)
  const name = entries.find((entry) => entry.toLowerCase() === 'manifest.json')
  if (!name) return
  const path = join(dir, name)
  const info = await lstat(path)
  const check = 'Verifique o arquivo preview/manifest.json antes de adicionar a narração.'
  if (!info.isFile() || info.size > 1024 * 1024) fail(409, check)
  const manifest = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const data = JSON.parse(await manifest.readFile('utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail(409, check)
    if (data.narration === null)
      fail(
        409,
        'A narração está desativada em preview/manifest.json. Remova o campo narration para usar a detecção automática.',
      )
    if (data.narration != null)
      fail(
        409,
        'O manifesto já define uma narração. Verifique o campo narration em preview/manifest.json.',
      )
  } catch (error) {
    if (error instanceof SyntaxError) fail(409, check)
    throw error
  } finally {
    await manifest.close()
  }
}

async function* chunks(req) {
  let total = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length
    if (total > maxBytes) fail(413, tooLarge)
    yield chunk
  }
  if (!total) fail(400, 'A narração está vazia.')
}

// Only the uploaded file descriptor is available to the probe. Never follow file or network URLs.
export async function probeAudio(path, ext) {
  const input = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    let output = ''
    const exit = await new Promise((done, reject) => {
      const child = spawn(
        'ffprobe',
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'fd',
          '-fd',
          '0',
          '-show_entries',
          'format=format_name,duration:stream=codec_type:stream_disposition=attached_pic',
          '-of',
          'json',
          '-i',
          'fd:',
        ],
        { stdio: [input.fd, 'pipe', 'ignore'], timeout: 30000 },
      )
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (data) => {
        if (output.length < 65536) output += data
        else child.kill()
      })
      child.once('error', reject)
      child.once('close', done)
    }).catch(() => fail(503, 'O FFprobe precisa estar disponível no Mac para validar a narração.'))
    if (exit !== 0) fail(422, invalid)
    const { format, streams } = JSON.parse(output)
    if (
      !format?.format_name?.split(',').includes(ext) ||
      !streams?.some((stream) => stream.codec_type === 'audio') ||
      streams.some((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    )
      fail(422, invalid)
    return Number(format.duration)
  } catch (error) {
    if (error instanceof SyntaxError) fail(422, invalid)
    throw error
  } finally {
    await input.close()
  }
}

export function createVoice(channelsPath, probe = probeAudio) {
  const root = resolve(channelsPath)
  const busy = new Set()
  return async function voice(req, res, url) {
    const match = /^\/api\/voice\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    if (!match) return false
    if (req.method !== 'POST') fail(405, 'Método não permitido.')
    const ext = url.searchParams.get('ext')?.toLowerCase()
    if (!formats.has(ext) || req.headers['content-type']?.split(';')[0] !== 'application/octet-stream')
      fail(415, invalid)
    if (Number(req.headers['content-length']) > maxBytes) fail(413, tooLarge)
    const dir = await projectPreview(root, match[1], match[2])
    const video = dirname(dir)
    if (busy.has(video)) fail(409, 'Há uma narração sendo adicionada a este vídeo.')
    busy.add(video)
    try {
      await mkdir(dir, { mode: 0o700 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
      await ensureFree(dir)
      const tmp = join(video, '.narration-' + randomUUID())
      const handle = await open(tmp, 'wx', 0o600)
      try {
        try {
          await handle.writeFile(chunks(req))
          await handle.sync()
        } finally {
          await handle.close()
        }
        const duration = await probe(tmp, ext)
        if (!Number.isFinite(duration) || duration <= 0) fail(422, invalid)
        if ((await projectPreview(root, match[1], match[2])) !== dir)
          fail(409, 'A pasta do vídeo mudou. Tente novamente.')
        await ensureFree(dir)
        const file = 'narration.' + ext
        // Publish atomically only if the name is still unoccupied.
        await link(tmp, join(video, file)).catch((error) => {
          if (error.code === 'EEXIST') fail(409, existing)
          throw error
        })
        res.writeHead(201, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(JSON.stringify({ file, duration }))
      } finally {
        await unlink(tmp)
      }
    } finally {
      busy.delete(video)
    }
    return true
  }
}
