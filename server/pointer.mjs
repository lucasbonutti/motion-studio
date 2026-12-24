import { randomUUID } from 'node:crypto'
import { mkdir, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { projectPreview } from './preview.mjs'
import { respond } from './projects.mjs'
import { checkDirectory, checkMark, jpeg, requestBody, validText, writeNew } from './review.mjs'

const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode })
}
async function replace(file, data) {
  const tmp = file + '.' + randomUUID()
  await writeNew(tmp, data)
  await rename(tmp, file).catch(async (error) => {
    await unlink(tmp).catch(() => {})
    throw error
  })
}

// What the director is looking at right now. The agent reads review/current.json when a chat
// message says "this one", without a note having been written.
export function createPointer(channelsPath) {
  let queue = Promise.resolve()
  return async function pointer(req, res, url) {
    const match = /^\/api\/pointer\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    if (!match) return false
    if (req.method !== 'POST') fail(405, 'Método não permitido.')
    const { frame, fps, scene, src, revision, range = null, mark = null, image } = await requestBody(req)
    const whole = (n) => Number.isSafeInteger(n) && n >= 0
    if (
      !whole(frame) ||
      !(fps >= 1 && fps <= 240) ||
      !validText(scene, 2048) ||
      !validText(src, 4096) ||
      !validText(revision, 256) ||
      (range !== null &&
        (!Array.isArray(range) || range.length !== 2 || !range.every(whole) || range[1] < range[0]))
    )
      fail(400, 'Confira o instante da prévia.')
    checkMark(mark)
    const photo = image === undefined ? null : jpeg(image)
    const task = queue.then(async () => {
      const dir = join(dirname(await projectPreview(channelsPath, match[1], match[2])), 'review')
      if (!(await checkDirectory(dir))) await mkdir(dir, { mode: 0o700 })
      if (photo) await replace(join(dir, 'current.jpg'), photo)
      const seconds = (n) => Math.round((n / fps) * 1000) / 1000
      const data = {
        seconds: seconds(frame),
        frame,
        fps,
        scene,
        src,
        revision,
        range: range && { start: seconds(range[0]), end: seconds(range[1] + 1) },
        selected: mark,
        image: photo ? 'current.jpg' : null,
        updatedAt: new Date().toISOString(),
      }
      await replace(join(dir, 'current.json'), JSON.stringify(data, null, 2) + '\n')
    })
    queue = task.catch(() => {})
    await task
    respond(res, 200, { ok: true })
    return true
  }
}
