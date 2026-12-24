import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, readdir, rename, link, symlink, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Writable } from 'node:stream'
import { createPreview, projectPreview, isNarrationName } from '../server/preview.mjs'

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), 'editor-preview-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const channelsPath = join(base, 'channels')
  const demoPath = join(base, 'demo')
  const channel = randomUUID(),
    video = randomUUID()
  const owner = join(channelsPath, 'channel--' + channel, 'videos', 'filme--' + video)
  await mkdir(owner, { recursive: true })
  const directory = join(owner, 'preview')
  const url = '/api/preview/' + channel + '/' + video + '/'
  const handler = createPreview({ channelsPath, demoPath })
  const request = async (path = 'manifest', headers = {}, method = 'GET') => {
    const chunks = []
    const res = new Writable({
      write(chunk, enc, done) {
        chunks.push(chunk)
        done()
      },
    })
    res.headers = new Headers()
    res.setHeader = (k, v) => res.headers.set(k, v)
    res.writeHead = (status, h = {}) => {
      res.code = status
      for (const [key, value] of Object.entries(h)) res.setHeader(key, value)
    }
    const req = { method, headers }
    const result = await handler(
      req,
      res,
      new URL(path.startsWith('/') ? path : url + path, 'http://127.0.0.1:4317'),
    )
    const data = Buffer.concat(chunks).toString()
    return { result, data, headers: res.headers, status: res.code }
  }
  const manifest = async (path = 'manifest') => JSON.parse((await request(path)).data)
  const save = (name, data = '') => writeFile(join(directory, name), data)
  return { base, owner, channelsPath, video, channel, url, demoPath, directory, request, manifest, save }
}

test('Vídeo vazio é válido sem criar pastas; a pasta de demonstração é independente', async (t) => {
  const { manifest, request, owner, demoPath, directory, channel, video, channelsPath } = await setup(t)
  const empty = await manifest()
  assert.equal(empty.fps, 30)
  assert.equal(empty.narration, null)
  assert.equal(empty.audioRevision, null)
  assert.deepEqual(empty.scenes, [])
  assert.deepEqual(await readdir(owner), [])
  assert.equal(await projectPreview(channelsPath, channel, video), directory)
  assert.equal((await request('/api/library')).result, false)
  assert.equal((await request('manifest', {}, 'HEAD')).data, '')
  await assert.rejects(request('manifest', {}, 'POST'), { statusCode: 405 })
  await mkdir(demoPath)
  await writeFile(join(demoPath, 'index.html'), '<h1>Teste</h1>')
  const demo = await manifest('/api/preview/demo/manifest')
  assert.notEqual(demo.assetBase, empty.assetBase)
  assert.equal(demo.scenes[0].src, 'index.html')
  assert.deepEqual((await manifest()).scenes, [])
})

test('Autodetecção de imagem, vídeo, módulo, página e narração', async (t) => {
  const { directory, save, manifest } = await setup(t)
  await mkdir(directory)
  await save('narration.ogg')
  assert.equal((await manifest()).narration, 'narration.ogg')
  assert.equal(isNarrationName('narração.M4A'), true)
  assert.equal(isNarrationName('pasta/narration.wav'), false)
  for (const filename of [
    'imagem.webp',
    'video.mov',
    'video.webm',
    'video.mp4',
    'scene.mjs',
    'scene.js',
    'index.html',
  ]) {
    await save(filename)
    const { scenes } = await manifest()
    assert.deepEqual(scenes, [{ src: filename, title: 'Cena 1', start: 0 }])
  }
  await save('manifest.json', JSON.stringify({ narration: null }))
  assert.equal((await manifest()).narration, null)
})

test('Quadros, capas e tempos vindos do manifesto. Alterar uma dependência recarrega somente a parte afetada', async (t) => {
  const { directory, save, manifest } = await setup(t)
  await mkdir(join(directory, 'arte'), { recursive: true })
  const config = {
    fps: 23.976,
    narration: 'voz.wav',
    scenes: [
      {
        title: 'Prólogo',
        start: 0,
        src: 'arte/poema.mjs',
        poster: 'capa.jpg',
        frames: ['capa.jpg', 'arte/fim.png'],
      },
      { title: 'Fim', start: 1.25, src: 'arte/fim.png' },
    ],
  }
  await save('manifest.json', JSON.stringify(config))
  for (const file of ['arte/poema.mjs', 'capa.jpg', 'arte/fim.png', 'voz.wav', 'arte/tema.css'])
    await save(file)
  const first = await manifest()
  assert.deepEqual(first.scenes, config.scenes)
  assert.equal(first.fps, 23.976)
  assert.equal(first.narration, 'voz.wav')
  assert.ok(first.audioRevision)
  assert.deepEqual(await manifest(), first)
  await save('arte/.oculto.js', 'invisível')
  await save('arquivo.txt', 'interno')
  assert.deepEqual(await manifest(), first)
  await save('arte/tema.css', 'body {color: red}')
  const visual = await manifest()
  assert.notEqual(visual.revision, first.revision)
  assert.equal(visual.audioRevision, first.audioRevision)
  await save('voz.wav', 'conteúdo fictício')
  const voice = await manifest()
  assert.notEqual(voice.audioRevision, first.audioRevision)
  assert.notEqual(voice.revision, visual.revision)
  assert.equal(voice.assetBase, first.assetBase)
  await rename(join(directory, 'arte', 'tema.css'), join(directory, 'arte', 'estilo.css'))
  assert.notEqual((await manifest()).revision, voice.revision)
})

test('Um manifesto intermediário inválido falha de modo recuperável', async (t) => {
  const { directory, save, manifest } = await setup(t)
  await mkdir(directory)
  await save('a.js')
  await save('a.css')
  const scene = { src: 'a.js', start: 0 }
  const bad = [
    '{',
    '[]',
    JSON.stringify({ fps: 0 }),
    JSON.stringify({ fps: '30' }),
    JSON.stringify({ narration: 'a.js' }),
    ...[
      [{ ...scene, start: 1 }],
      [scene, scene],
      [null],
      [{ ...scene, poster: 'a.js' }],
      [{ ...scene, frames: 1 }],
      [{ ...scene, frames: ['a.js'] }],
      [{ ...scene, src: '../a.js' }],
      [{ ...scene, src: 'a.css' }],
      [{ ...scene, src: 'inexistente.html' }],
      [{ ...scene, src: 'https://example.org/a.js' }],
    ].map((scenes) => JSON.stringify({ scenes })),
  ]
  for (const data of bad) {
    await save('manifest.json', data)
    await assert.rejects(manifest(), { statusCode: 422 })
  }
  await save('manifest.json', JSON.stringify({ scenes: [scene] }))
  assert.equal((await manifest()).scenes[0].src, 'a.js')
})

test('Leitura de módulos no sandbox usa caminho com permissão por projeto e nunca CORS universal', async (t) => {
  const { directory, save, manifest, request } = await setup(t)
  await mkdir(join(directory, 'public'), { recursive: true })
  await save('public/módulo 1.mjs', 'export default 1')
  await save('scene.js')
  await save('public/bg.svg', '<svg/>')
  const headers = { origin: 'null', 'sec-fetch-site': 'cross-site' }
  await assert.rejects(request('manifest', headers), { statusCode: 403 })
  await assert.rejects(request('files/scene.js', headers), { statusCode: 403 })
  const { assetBase } = await manifest()
  const path = assetBase + 'public/' + encodeURIComponent('módulo 1.mjs') + '?v=42'
  const js = await request(path, headers)
  assert.equal(js.status, 200)
  assert.equal(js.data, 'export default 1')
  assert.equal(js.headers.get('access-control-allow-origin'), 'null')
  assert.equal(js.headers.get('cross-origin-resource-policy'), 'cross-origin')
  assert.match(js.headers.get('content-type'), /^text\/javascript/)
  assert.equal(js.headers.get('cache-control'), 'no-store')
  const svg = await request(assetBase + 'public/bg.svg', { 'sec-fetch-site': 'cross-site' })
  assert.equal(svg.headers.get('access-control-allow-origin'), null)
  assert.match(svg.headers.get('content-security-policy'), /sandbox allow-scripts;/)
  assert.doesNotMatch(svg.headers.get('content-security-policy'), /allow-same-origin/)
  await assert.rejects(request(path, { origin: 'https://example.org' }), { statusCode: 403 })
  const demo = await manifest('/api/preview/demo/manifest')
  const token = demo.assetBase.split('/').at(-2)
  await assert.rejects(request('files/' + token + '/scene.js', headers), { statusCode: 403 })
})

test('Intervalos HTTP para vídeo e áudio preservam os bytes solicitados', async (t) => {
  const { directory, save, request } = await setup(t)
  await mkdir(directory)
  for (const name of ['narration.wav', 'video.mp4']) {
    await save(name, '0123456789')
    const path = 'files/' + name
    const head = await request(path, {}, 'HEAD')
    assert.equal(head.headers.get('content-length'), '10')
    assert.equal(head.data, '')
    for (const [range, body] of [
      ['bytes=0-1', '01'],
      ['bytes=-3', '789'],
      ['bytes=7-20', '789'],
      ['bytes=8-', '89'],
    ]) {
      const partial = await request(path, { range })
      assert.equal(partial.status, 206)
      assert.equal(partial.data, body)
      assert.equal(partial.headers.get('content-length'), String(body.length))
    }
    const bad = await request(path, { range: 'bytes=30-40' })
    assert.equal(bad.status, 416)
    assert.equal(bad.headers.get('content-range'), 'bytes */10')
  }
})

test('Isolamento do diretório, arquivos ocultos, caminho codificado e links', async (t) => {
  const { directory, save, request, owner, manifest } = await setup(t)
  await mkdir(directory)
  const outside = join(owner, 'video.json')
  await writeFile(outside, 'conteúdo privado')
  await save('.privado.json')
  await save('interno.txt')
  for (const file of [
    '.privado.json',
    '%2Eprivado.json',
    '..%2Fvideo.json',
    '..%5Cvideo.json',
    'interno.txt',
    '%00.js',
    'video.json',
  ]) {
    await assert.rejects(request('files/' + file), { statusCode: 404 })
  }
  await symlink(outside, join(directory, 'externo.json'))
  await assert.rejects(request('files/externo.json'), { statusCode: 404 })
  await assert.rejects(manifest(), { statusCode: 422 })
  await symlink(owner, join(directory, 'atalho'))
  await assert.rejects(request('files/atalho/video.json'), { statusCode: 409 })
  await link(outside, join(directory, 'duplo.json'))
  await assert.rejects(request('files/duplo.json'), { statusCode: 404 })
  await rename(directory, directory + '-old')
  await symlink(owner, directory)
  await assert.rejects(manifest(), { statusCode: 409 })
  await assert.rejects(request('files/video.json'), { statusCode: 409 })
})

test('the original voice is the only video input visible outside preview, even with a signed URL', async (t) => {
  const { owner, directory, request, manifest, save } = await setup(t)
  await mkdir(directory)
  await save('index.html', 'test')
  const before = await manifest()
  await writeFile(join(owner, 'narration.mp3'), 'original')
  await writeFile(join(owner, 'script.txt'), 'private')
  await writeFile(join(owner, 'secret.mp3'), 'private')
  const current = await manifest()
  assert.equal(current.narration, 'narration.mp3')
  assert.notEqual(current.revision, before.revision)
  const url = current.assetBase
  const headers = { origin: 'null' }
  assert.equal((await request(url + 'narration.mp3', headers)).data, 'original')
  for (const file of ['script.txt', 'secret.mp3', '..%2Fsecret.mp3', 'video.json'])
    await assert.rejects(request(url + file, headers), { statusCode: 404 })
  await save('narration.mp3', 'duplicate')
  await assert.rejects(manifest(), { statusCode: 422 })
  await rm(join(directory, 'narration.mp3'))
  await rm(join(owner, 'narration.mp3'))
  await symlink(join(owner, 'secret.mp3'), join(owner, 'narration.mp3'))
  await assert.rejects(manifest(), { statusCode: 422 })
  await assert.rejects(request(url + 'narration.mp3', headers), { statusCode: 422 })
})
