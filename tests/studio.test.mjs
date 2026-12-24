import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { studio } from '../server/start.mjs'

test('Motion Studio no servidor HTTP local', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'motion-http-'))
  const channelsPath = join(root, 'channels')
  const server = studio({
    channelsPath,
    refsPath: join(root, 'references'),
    cachePath: join(root, 'cache'),
  })
  t.after(async () => {
    if (server.listening) await new Promise((done) => server.close(done))
    await rm(root, { recursive: true, force: true })
  })
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening')
  } catch (error) {
    if (error.code === 'EPERM') return t.skip('Sandbox sem permissão para escutar na interface local.')
    throw error
  }
  const port = server.address().port
  const origin = 'http://127.0.0.1:' + port
  const json = { origin, 'content-type': 'application/json; charset=utf-8' }
  async function send(path, { method = 'GET', headers = {}, body, status = 200 } = {}) {
    const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false })
    const response = once(req, 'response')
    req.end(JSON.stringify(body))
    const [res] = await response
    const chunks = []
    for await (const chunk of res) chunks.push(chunk)
    const text = Buffer.concat(chunks).toString()
    assert.equal(res.statusCode, status, method + ' ' + path + ' ' + text.slice(0, 200))
    assert.match(res.headers['content-type'], /^application\/json/)
    const data = JSON.parse(text)
    if (status >= 400) assert.ok(data.error)
    return { data, headers: res.headers }
  }

  await t.test('status do estúdio e cabeçalhos locais', async () => {
    const { data, headers } = await send('/api/status')
    assert.equal(data.app, 'motion-studio-local')
    assert.equal(data.channelsPath, channelsPath)
    assert.equal(headers['cache-control'], 'no-store')
    assert.equal(headers['cross-origin-resource-policy'], 'same-origin')
    assert.equal(headers['x-content-type-options'], 'nosniff')
    assert.equal(headers['access-control-allow-origin'], undefined)
    await send('/api/status', { headers: { host: 'localhost:' + port } })
  })

  await t.test(
    'host, origem e formato da requisição são conferidos antes de alterar dados',
    async () => {
      await send('/api/status', { headers: { host: 'example.invalid:' + port }, status: 403 })
      await send('/api/channels', {
        headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' },
        status: 403,
      })
      for (const headers of [
        { 'content-type': 'application/json' },
        { ...json, origin: 'https://example.invalid' },
        { ...json, origin: 'http://localhost:' + port },
        { ...json, 'content-type': 'text/plain' },
      ]) {
        await send('/api/channels', { method: 'POST', headers, body: { name: 'Inválido' }, status: 403 })
      }
      await send('/api/channels', { method: 'DELETE', headers: json, status: 405 })
      assert.deepEqual((await send('/api/channels')).data, [])
    },
  )

  await t.test('canal e vídeo por HTTP, persistência no disco e metadados privados', async () => {
    const { data: channel } = await send('/api/channels', {
      method: 'POST',
      headers: json,
      body: { name: 'Mecânica' },
      status: 201,
    })
    const videos = '/api/channels/' + channel.id + '/videos'
    const { data: video } = await send(videos, {
      method: 'POST',
      headers: json,
      body: { title: 'Relógio' },
      status: 201,
    })
    await send(videos + '/' + video.id, {
      method: 'PATCH',
      headers: json,
      body: { status: 'review' },
    })
    const { data: channels } = await send('/api/channels')
    assert.equal(channels.length, 1)
    assert.equal(channels[0].name, 'Mecânica')
    assert.equal(channels[0].videos[0].id, video.id)
    assert.equal(channels[0].videos[0].status, 'review')
    const saved = JSON.parse(await readFile(join(channelsPath, video.path, 'video.json'), 'utf8'))
    assert.equal(saved.status, 'review')
    for (const path of [
      '/channels/' + video.path + '/video.json',
      '/server/start.mjs',
      '/package.json',
      '/.studio/config.json',
    ]) {
      await send(path, { status: 404 })
    }
  })

  await t.test('versions keep a private copy of the video-level narration', async () => {
    const {
      data: [channel],
    } = await send('/api/channels')
    const video = channel.videos[0]
    const id = channel.id + '/' + video.id
    const dir = join(channelsPath, video.path)
    const recording = join(dir, 'narration.mp3')
    await writeFile(recording, 'first take')
    await writeFile(join(dir, 'preview', 'scene.js'), 'export function renderFrame() {}')
    const { data: live } = await send('/api/preview/' + id + '/manifest')
    const { data: version } = await send('/api/versions/' + id, {
      method: 'POST',
      status: 201,
      headers: json,
      body: { revision: live.revision, seconds: 1, name: 'First cut' },
    })
    await writeFile(recording, 'second take')
    const { data: archived } = await send('/api/preview/' + id + '/versions/' + version.id + '/manifest')
    assert.equal(archived.revision, version.archivedRevision)
    assert.equal(archived.narration, 'narration.mp3')
    const audio = async (manifest) =>
      (await fetch(origin + manifest.assetBase + manifest.narration)).text()
    assert.equal(await audio(archived), 'first take')
    assert.equal(await audio(live), 'second take')
  })

  await t.test('biblioteca independente e somente leitura', async () => {
    assert.deepEqual((await send('/api/library')).data.references, [])
    await send('/api/library', { method: 'POST', headers: json, body: {}, status: 405 })
    await send('/api/compat/TT-001.mp4', { status: 404 })
  })
})
