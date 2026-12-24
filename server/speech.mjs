import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { manifest, projectPreview, recording } from './preview.mjs'
import { respond } from './projects.mjs'
import { hasAudioSignal } from './render.mjs'
import { probeAudio } from './voice.mjs'

const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode })
}

// Whisper runs on this Mac. The recording is only read, never changed or sent anywhere.
async function whisper(file) {
  if (!(await hasAudioSignal(file))) throw Error('A faixa está em silêncio. Confira a narração.')
  const dir = await mkdtemp(join(tmpdir(), 'motion-falas-'))
  try {
    let errors = ''
    const code = await new Promise((done, reject) => {
      const child = spawn(
        'whisper',
        [
          ...['--model', 'small', '--word_timestamps', 'True', '--fp16', 'False', '--verbose', 'False'],
          ...['--output_format', 'json', '--output_dir', dir, '--', file],
        ],
        { stdio: ['ignore', 'ignore', 'pipe'], timeout: 30 * 60 * 1000 },
      )
      child.stderr.on('data', (d) => (errors = (errors + d).slice(-600)))
      child.once('error', reject)
      child.once('close', done)
    }).catch(() => {
      throw Error('O Whisper não está disponível neste Mac.')
    })
    if (code !== 0) throw Error('A transcrição falhou. ' + errors.trim().split('\n').at(-1))
    const name = basename(file, extname(file)) + '.json'
    return JSON.parse(await readFile(join(dir, name), 'utf8'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const round = (n) => Math.round(n * 1000) / 1000
export function phrases(result) {
  return result.segments
    .map(({ start, end, text, words = [] }) => ({
      start: round(start),
      end: round(end),
      text: text.trim(),
      words: words.map((w) => ({ text: w.word.trim(), start: round(w.start), end: round(w.end) })),
    }))
    .filter((p) => p.text)
}

function validWord(item) {
  return (
    typeof item?.text === 'string' &&
    Number.isFinite(item.start) &&
    Number.isFinite(item.end) &&
    item.start >= 0 &&
    item.end >= item.start
  )
}

function validate(data) {
  if (
    !Array.isArray(data?.phrases) ||
    !data.phrases.every(
      (p) =>
        validWord(p) && (p.words === undefined || (Array.isArray(p.words) && p.words.every(validWord))),
    )
  )
    fail(409, 'Verifique o arquivo speech.json.')
  return data
}

export async function readSpeech(folder) {
  const handle = await open(
    join(folder, 'speech.json'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!handle) return null
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 32 * 1024 * 1024)
      fail(409, 'Verifique o arquivo speech.json.')
    return validate(JSON.parse(await handle.readFile('utf8')))
  } catch (e) {
    if (e instanceof SyntaxError) fail(409, 'Verifique o arquivo speech.json.')
    throw e
  } finally {
    await handle.close()
  }
}

async function synchronize(root, src, source, audioRevision, transcribe) {
  const folder = dirname(root)
  const result = await transcribe(source)
  const data = validate({
    audio: src,
    audioRevision,
    language: result.language,
    createdAt: new Date().toISOString(),
    phrases: phrases(result),
  })
  const tmp = join(folder, '.speech-' + randomUUID())
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    if ((await manifest(root, '', true)).audioRevision !== audioRevision)
      throw Error('A narração mudou durante a transcrição. Sincronize as falas de novo.')
    await rename(tmp, join(folder, 'speech.json'))
  } finally {
    await rm(tmp, { force: true })
  }
}

export function createSpeech(channelsPath, transcribe = whisper) {
  const jobs = new Map()
  return async function speech(req, res, url) {
    const match = /^\/api\/speech\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    if (!match) return false
    if (!['GET', 'POST'].includes(req.method)) fail(405, 'Método não permitido.')
    const root = await projectPreview(channelsPath, match[1], match[2])
    const folder = dirname(root)
    // If the job finishes during the read, the client must poll once more for the new file.
    const previous = jobs.get(folder)
    const data = await readSpeech(folder)
    let job = previous?.state === 'running' ? previous : jobs.get(folder)
    if (req.method === 'POST' && job?.state !== 'running') {
      job = { state: 'running' }
      jobs.set(folder, job)
      try {
        const { narration, embeddedAudio, audioRevision } = await manifest(root, '', true)
        const src = narration || embeddedAudio
        if (!src) fail(409, 'Adicione a narração antes de sincronizar as falas.')
        const voice = await recording(root)
        const source = voice?.name === src ? voice.path : join(root, src)
        if (narration) await probeAudio(source, extname(src).slice(1).toLowerCase())
        void synchronize(root, src, source, audioRevision, transcribe)
          .then(() => jobs.delete(folder))
          .catch((e) => jobs.set(folder, { state: 'failed', message: e.message.slice(0, 300) }))
      } catch (e) {
        jobs.delete(folder)
        throw e
      }
    }
    respond(res, req.method === 'POST' ? 202 : 200, {
      job: job ?? null,
      audioRevision: data?.audioRevision ?? null,
      phrases: data?.phrases ?? [],
    })
    return true
  }
}
