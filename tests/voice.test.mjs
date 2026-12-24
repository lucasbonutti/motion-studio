import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createVoice } from '../server/voice.mjs'
import { createPreview } from '../server/preview.mjs'

async function setup(t, probe = async () => 70.12) {
  const root = await mkdtemp(join(tmpdir(), 'studio-voice-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const channelsPath = join(root, 'channels')
  const channel = randomUUID(),
    video = randomUUID()
  const dir = join(channelsPath, 'channel--' + channel, 'videos', 'video--' + video)
  const preview = join(dir, 'preview')
  await mkdir(dir, { recursive: true })
  const route = channel + '/' + video
  const handler = createVoice(channelsPath, probe)
  const manifest = createPreview({ channelsPath, demoPath: join(root, 'demo') })
  const request = async ({
    ext = 'wav',
    method = 'POST',
    id = route,
    data = [Buffer.from('a'), Buffer.from('b')],
    headers = {},
  } = {}) => {
    const req = Object.assign(Readable.from(data), {
      method,
      headers: { 'content-type': 'application/octet-stream', ...headers },
    })
    const res = {
      writeHead(status) {
        this.status = status
      },
      end(body) {
        this.body = JSON.parse(body)
      },
    }
    const url = new URL('/api/voice/' + id + '?ext=' + ext, 'http://localhost')
    assert.equal(await handler(req, res, url), true)
    assert.equal(res.status, 201)
    return res.body
  }
  const readManifest = async () => {
    const res = {
      writeHead() {},
      setHeader() {},
      end(body) {
        this.body = JSON.parse(body)
      },
    }
    await manifest(
      { method: 'GET', headers: {} },
      res,
      new URL('/api/preview/' + route + '/manifest', 'http://localhost'),
    )
    return res.body
  }
  return { root, dir, route, preview, request, handler, readManifest }
}

test('a narração é publicada inteira e detectada pela prévia sem modificar o manifesto', async (t) => {
  const { preview, dir, request, readManifest } = await setup(t, async (path, ext) => {
    assert.equal(await readFile(path, 'utf8'), 'ab')
    assert.equal(ext, 'm4a')
    assert.deepEqual(await readdir(preview), ['manifest.json'])
    return 75.125
  })
  await mkdir(preview)
  const config = '{"fps":24,"scenes":[]}'
  await writeFile(join(preview, 'manifest.json'), config)
  const before = await readManifest()
  assert.deepEqual(await request({ ext: 'm4a' }), { file: 'narration.m4a', duration: 75.125 })
  const after = await readManifest()
  assert.notEqual(after.revision, before.revision)
  assert.equal(after.narration, 'narration.m4a')
  assert.equal(await readFile(join(preview, 'manifest.json'), 'utf8'), config)
  await assert.rejects(request({ ext: 'mp3' }), { statusCode: 409 })
  assert.equal(await readFile(join(dir, 'narration.m4a'), 'utf8'), 'ab')
  assert.deepEqual((await readdir(dir)).sort(), ['narration.m4a', 'preview'])
})

test('protege a narração existente ou configurada e evita conflito com links', async (t) => {
  const { preview, root, request } = await setup(t)
  await mkdir(preview)
  for (const cfg of ['{', '{"narration":"voz.wav"}', '{"narration":null}']) {
    await writeFile(join(preview, 'manifest.json'), cfg)
    await assert.rejects(request(), { statusCode: 409 })
  }
  await rm(join(preview, 'manifest.json'))
  await writeFile(join(preview, 'NARRATION.opus'), 'original')
  await assert.rejects(request(), { statusCode: 409 })
  await rename(preview, join(root, 'original'))
  await symlink(join(root, 'original'), preview)
  await assert.rejects(request(), { statusCode: 409 })
  assert.deepEqual(await readdir(join(root, 'original')), ['NARRATION.opus'])
})

test('rejeita corpo inválido e rota indevida antes de publicar dados', async (t) => {
  const { request, handler, route, preview, dir } = await setup(t, async () => NaN)
  assert.equal(await handler({}, {}, new URL('http://localhost/api/channels')), false)
  await assert.rejects(request({ method: 'GET' }), { statusCode: 405 })
  await assert.rejects(request({ id: route.split('/')[0] + '/..%2Ffora' }), { statusCode: 404 })
  await assert.rejects(request({ ext: 'exe' }), { statusCode: 415 })
  await assert.rejects(request({ headers: { 'content-type': 'text/plain' } }), { statusCode: 415 })
  await assert.rejects(request({ headers: { 'content-length': String(200 * 1024 * 1024 + 1) } }), {
    statusCode: 413,
  })
  await assert.rejects(request({ data: [] }), { statusCode: 400 })
  await assert.rejects(request(), { statusCode: 422 })
  assert.deepEqual(await readdir(dir), ['preview'])
  assert.deepEqual(await readdir(preview), [])
})

test('a validação não impede um novo áudio de outra origem e não o sobrescreve', async (t) => {
  const { preview, request } = await setup(t, async () => {
    await assert.rejects(request({ ext: 'mp3' }), { statusCode: 409 })
    await writeFile(join(preview, 'narration.ogg'), 'outro')
    return 8
  })
  await assert.rejects(request(), { statusCode: 409 })
  assert.deepEqual(await readdir(preview), ['narration.ogg'])
  assert.equal(await readFile(join(preview, 'narration.ogg'), 'utf8'), 'outro')
})
