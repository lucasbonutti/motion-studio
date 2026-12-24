import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { projectPreview } from './preview.mjs'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const statusValues = ['pending', 'revised', 'approved', 'deleted']
const noteFields = ['text', 'frame', 'endFrame', 'fps', 'scene', 'src', 'revision', 'mark', 'image']
const imageLimit = 4 * 1024 * 1024
const indexLimit = 32 * 1024 * 1024
const bodyLimit = 4 * Math.ceil(imageLimit / 3) + 256 * 1024
const badIndex = 'Verifique revisao/notas.json. As anotações originais foram preservadas.'

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode })
}

function fields(value, allowed) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Object.keys(value).length ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    fail(400, 'Campos de anotação inválidos.')
}

export function validText(value, max) {
  return typeof value === 'string' && value.length <= max && value.trim() && !value.includes('\0')
}

function checkPatch({ text, status }) {
  if (text !== undefined && !validText(text, 5000))
    fail(400, 'Escreva uma anotação de até 5.000 caracteres.')
  if (status !== undefined && !statusValues.includes(status)) fail(400, 'Estado da anotação inválido.')
}

export function checkMark(mark) {
  if (mark === null) return
  fields(mark, ['kind', 'points', 'label', 'selector'])
  const { kind, points, label, selector } = mark
  if (
    !['pin', 'circle', 'arrow', 'pen', 'element'].includes(kind) ||
    !Array.isArray(points) ||
    !points.length ||
    points.length > 4096 ||
    (kind === 'pin' && points.length !== 1) ||
    (['circle', 'arrow'].includes(kind) && points.length !== 2) ||
    points.some(
      (p) => !Array.isArray(p) || p.length !== 2 || p.some((n) => !Number.isFinite(n) || n < 0 || n > 1),
    ) ||
    (label != null && !validText(label, 1024)) ||
    (selector != null && !validText(selector, 4096))
  )
    fail(400, 'A marcação no quadro é inválida.')
}

function checkNote(note) {
  const { frame, endFrame, fps, scene, src, revision } = note
  if (
    !Number.isSafeInteger(frame) ||
    frame < 0 ||
    (endFrame !== null && (!Number.isSafeInteger(endFrame) || endFrame < frame)) ||
    !Number.isFinite(fps) ||
    fps < 1 ||
    fps > 240 ||
    !validText(scene, 2048) ||
    !validText(src, 4096) ||
    !validText(revision, 256) ||
    note.text === undefined
  )
    fail(400, 'Confira a cena, a versão, os quadros e o texto da anotação.')
  checkPatch(note)
  checkMark(note.mark)
}

export function jpeg(image) {
  const prefix = 'data:image/jpeg;base64,'
  if (typeof image !== 'string' || !image.startsWith(prefix)) fail(400, 'Envie uma captura JPEG.')
  const base64 = image.slice(prefix.length)
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.length > imageLimit) fail(413, 'A captura excede 4 MB.')
  if (
    bytes.toString('base64') !== base64 ||
    bytes.length < 5 ||
    bytes.readUIntBE(0, 3) !== 0xffd8ff ||
    bytes.readUInt16BE(bytes.length - 2) !== 0xffd9
  )
    fail(400, 'Captura JPEG inválida.')
  return bytes
}

export async function requestBody(req) {
  if (Number(req.headers?.['content-length']) > bodyLimit) fail(413, 'Anotação muito grande.')
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > bodyLimit) fail(413, 'Anotação muito grande.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    fail(400, 'JSON inválido.')
  }
}

// Review files live outside preview, so adding a note never changes the scene revision.
export async function checkDirectory(dir) {
  const stat = await lstat(dir).catch((err) => {
    if (err.code !== 'ENOENT') throw err
  })
  if (stat && !stat.isDirectory()) fail(409, 'Pasta de revisão inválida ou vinculada.')
  return !!stat
}

async function readLocal(path, limit) {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((err) => {
    if (err.code === 'ELOOP') fail(409, 'Links não são permitidos na revisão.')
    throw err
  })
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit)
      fail(409, 'Arquivo de revisão inválido ou vinculado.')
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}

async function readNotes(path) {
  const bytes = await readLocal(path, indexLimit).catch((err) => {
    if (err.code !== 'ENOENT') throw err
  })
  if (!bytes) return []
  try {
    const index = JSON.parse(bytes.toString('utf8'))
    fields(index, ['notes'])
    if (!Array.isArray(index.notes)) fail(409, badIndex)
    const ids = new Set()
    for (const note of index.notes) {
      fields(note, [...noteFields, 'id', 'status', 'createdAt', 'updatedAt'])
      const { id, image, createdAt, updatedAt } = note
      if (
        typeof id !== 'string' ||
        !idPattern.test(id) ||
        ids.has(id) ||
        !Number.isFinite(Date.parse(createdAt)) ||
        !Number.isFinite(Date.parse(updatedAt)) ||
        note.status === undefined ||
        (image !== undefined && image !== id + '.jpg')
      )
        fail(409, badIndex)
      ids.add(id)
      checkNote(note)
    }
    return index.notes
  } catch {
    fail(409, badIndex)
  }
}

export async function writeNew(path, data) {
  const handle = await open(path, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    await unlink(path).catch(() => {})
    throw error
  }
}

async function save(path, notes, photo) {
  const index = JSON.stringify({ notes }, null, 2) + '\n'
  if (Buffer.byteLength(index) > indexLimit) fail(413, 'A revisão excede 32 MB.')
  const tmp = path + '.' + randomUUID()
  await writeNew(tmp, index)
  let capture
  try {
    if (photo) {
      const file = join(dirname(path), notes.at(-1).image)
      await writeNew(file, photo)
      capture = file
    }
    await rename(tmp, path)
  } catch (error) {
    if (capture) await unlink(capture).catch(() => {})
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export function createReview(channelsPath, fallback) {
  let queue = Promise.resolve()
  return async function review(req, res, url) {
    const match = /^(\/api\/review\/([^/]+)\/([^/]+))(?:\/([^/]+)(\/marked)?)?$/.exec(url.pathname)
    if (!match) return false
    const [, base, channel, video, item, marked] = match
    const photo = item?.endsWith('.jpg')
    const reading = req.method === 'GET' || req.method === 'HEAD'
    if (item && !idPattern.test(photo ? item.slice(0, -4) : item)) fail(404, 'Anotação não encontrada.')
    if (
      marked
        ? photo || req.method !== 'POST'
        : reading
          ? item && !photo
          : photo || req.method !== (item ? 'PATCH' : 'POST')
    )
      fail(405, 'Método não permitido.')
    const body = reading ? null : await requestBody(req)

    async function handle() {
      const dir = join(dirname(await projectPreview(channelsPath, channel, video)), 'revisao')
      const path = join(dir, 'notas.json')
      const exists = await checkDirectory(dir)
      const notes = exists ? await readNotes(path) : []
      // Keep a flattened picture for the agent, separate from the clean capture
      // and from the editable comment. Neither the frame nor its geometry can change.
      if (marked) {
        const note = notes.find((n) => n.id === item)
        if (!note?.image || !note.mark || note.status !== 'pending')
          fail(409, 'Confira a anotação e a captura antes de copiar.')
        fields(body, ['image'])
        const image = jpeg(body.image)
        const name = item + '-marcada.jpg'
        const file = join(dir, name)
        const tmp = file + '.' + randomUUID()
        await writeNew(tmp, image)
        try {
          await rename(tmp, file)
        } catch (error) {
          await unlink(tmp).catch(() => {})
          throw error
        }
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        res.end(JSON.stringify({ name }))
        return
      }
      if (photo) {
        if (!notes.some((note) => note.image === item)) fail(404, 'Captura não encontrada.')
        const bytes = await readLocal(join(dir, item), imageLimit)
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'no-store',
          'Content-Length': bytes.length,
        })
        res.end(req.method === 'HEAD' ? undefined : bytes)
        return
      }
      if (!reading) {
        const updatedAt = new Date().toISOString()
        let image
        if (item) {
          fields(body, ['status', 'text'])
          checkPatch(body)
          const note = notes.find((n) => n.id === item)
          if (!note) fail(404, 'Anotação não encontrada.')
          Object.assign(note, body, { updatedAt })
        } else {
          fields(body, noteFields)
          checkNote(body)
          const id = randomUUID()
          if (body.image !== undefined) {
            image = jpeg(body.image)
          } else if (fallback && /\.(?:html?|m?js|svg)$/i.test(body.src)) {
            // Losing a screenshot must never lose a correction.
            image = await fallback(req, channel, video, body, dirname(dir)).catch(() => undefined)
          }
          if (image) body.image = id + '.jpg'
          notes.push({ id, status: 'pending', createdAt: updatedAt, updatedAt, ...body })
        }
        if (!exists) await mkdir(dir, { mode: 0o700 })
        await save(path, notes, image)
      }
      for (const note of notes) if (note.image) note.image = base + '/' + note.image
      res.writeHead(reading || item ? 200 : 201, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ path, notes }))
    }
    if (reading) await handle()
    else {
      // Both tabs may save a note at once. Re-read the current file inside the serialized operation.
      const task = queue.then(handle)
      queue = task.catch(() => {})
      await task
    }
    return true
  }
}
