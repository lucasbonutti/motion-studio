import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { serveMedia } from './references.mjs'

function problem(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

async function inspect(file) {
  return lstat(file, { bigint: true }).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
}

// Check every component before writing, including a possibly missing .studio parent.
async function ensureDirectory(dir) {
  if (dir === dirname(dir)) return
  if (process.platform === 'darwin' && ['/var', '/tmp'].includes(dir)) return
  await ensureDirectory(dirname(dir))
  let stat = await inspect(dir)
  if (!stat) {
    await mkdir(dir, { mode: 0o700 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
    stat = await inspect(dir)
  }
  if (!stat?.isDirectory()) throw problem(409, 'Pasta de cache inválida.')
}

function cacheName(id, info) {
  return `${id}.${info.size}.${info.mtimeNs}.mp4`
}

async function convert(id, source, target) {
  await ensureDirectory(dirname(target))
  if ((await inspect(target))?.isFile()) return
  const work = await mkdtemp(join(dirname(target), '.generating-'))
  const output = join(work, 'preview.mp4')
  let input
  try {
    // A seekable descriptor lets FFmpeg decode this file without access to linked inputs.
    input = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await input.stat({ bigint: true })
    if (!stat.isFile() || join(dirname(target), cacheName(id, stat)) !== target) {
      throw problem(409, 'O arquivo mudou. Tente novamente.')
    }
    await new Promise((done, reject) => {
      const child = spawn(
        'ffmpeg',
        [
          '-nostdin',
          '-v',
          'error',
          '-n',
          '-protocol_whitelist',
          'fd',
          '-fd',
          '0',
          '-i',
          'fd:',
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          '-map_metadata',
          '-1',
          '-map_chapters',
          '-1',
          '-vf',
          "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
          '-c:v',
          'libx264',
          '-threads',
          '2',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'veryfast',
          '-crf',
          '25',
          '-fps_mode:v',
          'vfr',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          output,
        ],
        { stdio: [input.fd, 'ignore', 'ignore'], timeout: 600_000 },
      )
      child.once('error', () => reject(problem(503, 'FFmpeg indisponível neste Mac.')))
      child.once('close', (code) =>
        code === 0 ? done() : reject(problem(422, 'Não foi possível converter a prévia.')),
      )
    })
    await rename(output, target)
  } finally {
    await input?.close()
    await rm(work, { recursive: true, force: true })
  }
}

export function createCompatibility(cacheDir, videoPath) {
  const root = resolve(cacheDir)
  const pending = new Map()
  let queue = Promise.resolve()

  return async function compatibility(req, res, url) {
    const match = /^\/api\/compat\/([a-zA-Z0-9-]{1,100})\.mp4$/.exec(url.pathname)
    if (!match) return false
    if (req.method !== 'GET' && req.method !== 'HEAD') throw problem(405, 'Método não permitido.')
    const id = match[1]
    const path = await videoPath(id)
    if (!path || !isAbsolute(path)) throw problem(404, 'Referência não encontrada.')
    const source = await inspect(path)
    if (!source?.isFile()) throw problem(404, 'Arquivo de origem indisponível.')
    const file = join(root, cacheName(id, source))
    await ensureDirectory(root)
    const cached = await inspect(file)
    if (cached && !cached.isFile()) throw problem(409, 'Prévia inválida.')
    if (!cached) {
      if (!pending.has(file)) {
        const task = queue.then(() => convert(id, path, file)).finally(() => pending.delete(file))
        pending.set(file, task)
        queue = task.catch(() => {})
      }
      await pending.get(file)
    }
    if (!res.destroyed) await serveMedia(req, res, file)
    return true
  }
}
