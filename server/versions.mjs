import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { inventory, manifest, projectPreview } from './preview.mjs'
import { readBody, respond } from './projects.mjs'

const uid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const route = new RegExp('^/api/versions/(' + uid + ')/(' + uid + ')(?:/(' + uid + ')/(export|movie))?$')
const valid = new RegExp('^' + uid + '$')
const fail = (statusCode, message) => {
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
  if (stat && !stat.isDirectory()) fail(409, 'Use uma pasta de versões local, sem links.')
  return !!stat
}
async function readRecord(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = await handle.stat()
    if (!st.isFile() || st.nlink !== 1 || st.size > 65536) fail(409, 'Registro de versão inválido.')
    return JSON.parse(await handle.readFile('utf8'))
  } finally {
    await handle.close()
  }
}
async function versionAt(archive, id) {
  const dir = join(archive, id)
  if (!(await directory(dir))) fail(404, 'Versão não encontrada.')
  const record = await readRecord(join(dir, 'version.json'))
  // The download path is derived server-side, never accepted from a metadata file.
  delete record.movie
  if (
    record.id !== id ||
    !['9:16', '16:9', '1:1'].includes(record.format) ||
    !Number.isFinite(record.seconds) ||
    record.seconds <= 0 ||
    record.seconds > 86400 ||
    typeof record.name !== 'string' ||
    typeof record.createdAt !== 'string'
  )
    fail(409, 'Dados da versão inválidos.')
  const exported = await readRecord(join(dir, 'export.json')).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  const exportsDir = join(dirname(archive), 'exports')
  if (exported && (await directory(exportsDir))) {
    const file = join(exportsDir, id + '.mp4')
    const stat = await lstat(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (stat?.isFile() && stat.nlink === 1 && stat.size === exported.bytes)
      record.movie = { ...exported, path: file }
  }
  return record
}
async function history(archive) {
  if (!(await directory(archive))) return []
  const rows = []
  for (const id of await readdir(archive)) if (valid.test(id)) rows.push(await versionAt(archive, id))
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
async function snapshot(root, archive, body) {
  if (
    !body ||
    !Number.isFinite(body.seconds) ||
    body.seconds <= 0 ||
    body.seconds > 86400 ||
    typeof body.name !== 'string' ||
    body.name.length > 120
  )
    fail(400, 'Confira a duração e o nome da versão.')
  const data = await manifest(root, '', true)
  if (!data.scenes.length) fail(422, 'Adicione uma cena antes de guardar uma versão.')
  if (data.revision !== body.revision)
    fail(409, 'A prévia mudou. Confira o quadro atual e tente novamente.')
  const { format, duration } = await readRecord(join(dirname(root), 'video.json'))
  const seconds = data.narration ? body.seconds : (data.nativeDuration ?? duration)
  if (
    !['9:16', '16:9', '1:1'].includes(format) ||
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > 86400
  )
    fail(422, 'Confira o formato e a duração do vídeo.')
  await directory(archive, true)
  const list = await history(archive)
  const existing = list.find(
    (v) =>
      v.revision === data.revision &&
      v.format === format &&
      v.seconds === seconds &&
      (!data.tracks.length || !v.movie || v.movie.mixed === true),
  )
  if (existing && body.reuse === true) return existing
  const id = randomUUID()
  const tmp = await mkdtemp(join(archive, '.new-'))
  try {
    const preview = join(tmp, 'preview')
    await mkdir(preview)
    const inv = await inventory(root, true)
    if (inv.revision !== data.revision) fail(409, 'A prévia está sendo atualizada. Tente novamente.')
    for (const path of inv.files) {
      const output = join(preview, path)
      await mkdir(dirname(output), { recursive: true })
      const source = inv.voice?.name === path ? inv.voice.path : join(root, path)
      await copyFile(source, output, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
    }
    if ((await inventory(root, true)).revision !== data.revision)
      fail(409, 'A prévia mudou durante a cópia. Tente novamente.')
    const record = {
      id,
      revision: data.revision,
      archivedRevision: (await inventory(preview)).revision,
      name: body.name.trim() || 'Versão ' + (list.length + 1),
      createdAt: new Date().toISOString(),
      fps: data.fps,
      format,
      seconds,
    }
    await writeFile(join(tmp, 'version.json'), JSON.stringify(record, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    })
    await rename(tmp, join(archive, id))
    return record
  } catch (e) {
    await rm(tmp, { recursive: true, force: true })
    throw e
  }
}

export function createVersions(channelsPath) {
  const jobs = new Map()
  const writing = new Set()
  async function produce(origin, channel, video, archive, version, job) {
    const folder = join(archive, version.id)
    const output = join(folder, '.' + randomUUID() + '.mp4')
    const root = join(folder, 'preview')
    try {
      const { renderMovie } = await import('./render.mjs')
      const response = await fetch(
        origin + '/api/preview/' + channel + '/' + video + '/versions/' + version.id + '/manifest',
      )
      if (!response.ok) throw Error('A versão está indisponível.')
      const data = await response.json()
      if (data.revision !== version.archivedRevision)
        throw Error('A versão guardada foi alterada no disco. Salve outra prévia.')
      // Restrict the cache to this video's local folder, outside all public paths.
      const cache = join(archive, '.cache')
      await directory(cache, true)
      const metrics = await renderMovie({
        origin,
        root,
        manifest: data,
        output,
        cache,
        seconds: version.seconds,
        format: version.format,
        progress: (fraction, message) => Object.assign(job, { fraction, message }),
      })
      if ((await inventory(root)).revision !== data.revision)
        throw Error('A versão foi modificada durante a exportação.')
      const stat = await lstat(output)
      if (!stat.isFile() || !stat.size) throw Error('Arquivo de saída vazio.')
      const info = {
        ...metrics,
        mixed: data.tracks.length > 0,
        bytes: stat.size,
        createdAt: new Date().toISOString(),
      }
      const tmp = join(folder, '.' + randomUUID() + '.json')
      await writeFile(tmp, JSON.stringify(info, null, 2) + '\n', { flag: 'wx' })
      const exportsDir = join(dirname(archive), 'exports')
      await directory(exportsDir, true)
      await rename(output, join(exportsDir, version.id + '.mp4'))
      await rename(tmp, join(folder, 'export.json'))
      Object.assign(job, { state: 'done', fraction: 1, message: 'MP4 verificado.' })
    } catch (e) {
      Object.assign(job, { state: 'failed', message: e.message?.slice(0, 350) || 'Erro na exportação.' })
      await rm(output, { force: true }).catch(() => {})
    }
  }
  return async function versions(req, res, url) {
    const match = route.exec(url.pathname)
    if (!match) return false
    const [, channel, video, id, action] = match
    const root = await projectPreview(channelsPath, channel, video)
    const archive = join(dirname(root), 'versions')
    if (!id && req.method === 'GET') {
      respond(res, 200, { versions: await history(archive), job: jobs.get(root) ?? null })
    } else if (!id && req.method === 'POST') {
      const body = await readBody(req)
      if (writing.has(root)) fail(409, 'A versão anterior ainda está sendo salva.')
      writing.add(root)
      try {
        respond(res, 201, await snapshot(root, archive, body))
      } finally {
        writing.delete(root)
      }
    } else if (id && (await directory(archive))) {
      const v = await versionAt(archive, id)
      if (action === 'movie' && req.method === 'GET') {
        if (!v.movie) fail(404, 'Exporte o vídeo primeiro.')
        const handle = await open(v.movie.path, constants.O_RDONLY | constants.O_NOFOLLOW)
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Disposition': 'attachment; filename="motion-' + id.slice(0, 8) + '.mp4"',
          'Content-Length': v.movie.bytes,
        })
        await pipeline(handle.createReadStream(), res).catch((e) => {
          if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw e
        })
      } else if (action === 'export' && req.method === 'POST') {
        if (v.movie)
          return (
            respond(res, 200, { id, state: 'done', fraction: 1, message: 'MP4 verificado.' }) ?? true
          )
        if (jobs.get(root)?.state === 'running') fail(409, 'Este vídeo já está sendo exportado.')
        const job = { id, fraction: 0, state: 'running', message: 'Preparando a exportação…' }
        jobs.set(root, job)
        respond(res, 202, job)
        void produce('http://127.0.0.1:' + req.socket.localPort, channel, video, archive, v, job)
      } else fail(405, 'Operação inválida.')
    } else fail(id ? 404 : 405, 'Operação indisponível.')
    return true
  }
}
