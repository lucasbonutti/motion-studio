import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createPointer } from '../server/pointer.mjs'
import { createSpeech } from '../server/speech.mjs'
import { manifest } from '../server/preview.mjs'

function silentVoice(dir) {
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 's16le', '-ar', '44100', '-ac', '1', '-i', '/dev/zero'],
    ...['-t', '1', '-c:a', 'copy'],
    join(dir, 'narration.wav'),
  ])
}

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-speech-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const channel = randomUUID(),
    video = randomUUID()
  const dir = join(root, 'channel--' + channel, 'videos', 'video--' + video)
  await mkdir(join(dir, 'preview'), { recursive: true })
  const call = async (handler, api, method = 'GET', body) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method,
      headers: { 'content-type': 'application/json' },
    })
    const res = {
      writeHead(status) {
        this.status = status
      },
      end(data) {
        this.body = JSON.parse(data)
      },
    }
    const url = new URL('/api/' + api + '/' + channel + '/' + video, 'http://localhost')
    assert.equal(await handler(req, res, url), true)
    return res
  }
  async function finished(handler) {
    for (let i = 0; i < 100; i++) {
      const { body } = await call(handler, 'speech')
      if (body.job?.state !== 'running') return body
      await new Promise((done) => setTimeout(done, 10))
    }
    assert.fail('A sincronização não terminou')
  }
  return { root, dir, call, finished }
}

test('as falas ganham tempo por palavra e guardam a gravação de origem', async (t) => {
  const { root, dir, call, finished } = await setup(t)
  const { promise, resolve } = Promise.withResolvers()
  let calls = 0
  const handler = createSpeech(root, async () => {
    calls++
    await promise
    return {
      language: 'pt',
      segments: [
        { start: 0, end: 1.23456, text: ' Olá mundo.', words: [{ word: ' Olá', start: 0, end: 0.5 }] },
        { start: 2, end: 3, text: '  ' },
      ],
    }
  })
  await assert.rejects(call(handler, 'speech', 'POST'), { statusCode: 409 })
  silentVoice(dir)
  const m = await manifest(join(dir, 'preview'), '', true)
  const start = () => call(handler, 'speech', 'POST')
  for (const started of await Promise.all([start(), start()])) {
    assert.equal(started.status, 202)
    assert.equal(started.body.job.state, 'running')
  }
  assert.equal(calls, 1)
  resolve()
  const result = await finished(handler)
  assert.equal(result.job, null)
  assert.equal(result.audioRevision, m.audioRevision)
  assert.deepEqual(result.phrases, [
    { start: 0, end: 1.235, text: 'Olá mundo.', words: [{ text: 'Olá', start: 0, end: 0.5 }] },
  ])
  assert.deepEqual((await readdir(dir)).sort(), ['narration.wav', 'preview', 'speech.json'])
})

test('silêncio digital não cria falas inventadas pelo transcritor', async (t) => {
  const { root, dir, call, finished } = await setup(t)
  silentVoice(dir)
  const handler = createSpeech(root)
  await call(handler, 'speech', 'POST')
  const { job } = await finished(handler)
  assert.equal(job.state, 'failed')
  assert.match(job.message, /silêncio/)
  assert.deepEqual((await readdir(dir)).sort(), ['narration.wav', 'preview'])
})

test('trocar a voz durante a sincronização preserva as falas anteriores', async (t) => {
  const { root, dir, call, finished } = await setup(t)
  const { promise, resolve } = Promise.withResolvers()
  const handler = createSpeech(root, () => promise)
  const saved = JSON.stringify({ phrases: [{ text: 'Antes', start: 0, end: 1 }] })
  const path = join(dir, 'speech.json')
  await writeFile(path, saved)
  silentVoice(dir)
  await call(handler, 'speech', 'POST')
  await rm(join(dir, 'narration.wav'))
  silentVoice(dir)
  resolve({ segments: [{ text: 'Depois', start: 0, end: 1 }] })
  const result = await finished(handler)
  assert.equal(result.job.state, 'failed')
  assert.match(result.job.message, /narração mudou/)
  assert.equal(await readFile(path, 'utf8'), saved)
  assert.deepEqual((await readdir(dir)).sort(), ['narration.wav', 'preview', 'speech.json'])
})

test('um speech.json inválido é apontado sem ser substituído', async (t) => {
  const { root, dir, call } = await setup(t)
  const handler = createSpeech(root, async () => ({ segments: [] }))
  silentVoice(dir)
  const item = { text: 'A', start: 0, end: 1 }
  for (const invalid of [
    { text: 1 },
    { start: -1 },
    { end: -1 },
    { words: 'A' },
    { words: [null] },
    { words: [{ ...item, start: 2 }] },
    { words: [{ ...item, end: '1' }] },
  ]) {
    const data = JSON.stringify({ phrases: [{ ...item, ...invalid }] })
    await writeFile(join(dir, 'speech.json'), data)
    for (const method of ['GET', 'POST'])
      await assert.rejects(call(handler, 'speech', method), { statusCode: 409 })
    assert.equal(await readFile(join(dir, 'speech.json'), 'utf8'), data)
  }
})

test('o instante em exibição fica legível para o agente', async (t) => {
  const { root, dir, call } = await setup(t)
  const handler = createPointer(root)
  const now = { frame: 45, fps: 30, scene: 'Abertura', src: 'abertura.js', revision: 'abc' }
  assert.equal((await call(handler, 'pointer', 'POST', { ...now, range: [30, 59] })).status, 200)
  const saved = JSON.parse(await readFile(join(dir, 'review/current.json'), 'utf8'))
  assert.equal(saved.seconds, 1.5)
  assert.deepEqual(saved.range, { start: 1, end: 2 })
  assert.equal(saved.image, null)
  assert.deepEqual(await readdir(join(dir, 'review')), ['current.json'])
  for (const bad of [{ frame: -1 }, { range: [9, 2] }, { fps: 0 }, { image: 'data:text/html,x' }])
    await assert.rejects(call(handler, 'pointer', 'POST', { ...now, ...bad }))
})

test('as faixas de som do manifesto são conferidas', async (t) => {
  const { dir } = await setup(t)
  const preview = join(dir, 'preview')
  await writeFile(join(preview, 'music.mp3'), 'a')
  assert.deepEqual(
    (await manifest(preview, '')).tracks.map((x) => [x.kind, x.src]),
    [['music', 'music.mp3']],
  )
  const write = (audio) =>
    writeFile(join(preview, 'manifest.json'), JSON.stringify({ fps: 24, scenes: [], audio }))
  await write([{ kind: 'effect', title: 'Corte', src: 'music.mp3', start: 2, volume: 0.4 }])
  const [track] = (await manifest(preview, '')).tracks
  assert.equal(track.start, 2)
  assert.equal(track.volume, 0.4)
  assert(track.revision)
  for (const bad of [
    { kind: 'effect', src: '../fora.mp3' },
    { kind: 'effect', src: 'music.mp3', volume: 3 },
    { kind: 'effect', src: 'music.mp3', start: -1 },
    { kind: 'outro', src: 'music.mp3' },
  ]) {
    await write([bad])
    await assert.rejects(manifest(preview, ''), JSON.stringify(bad))
  }
})
