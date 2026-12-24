import test from 'node:test'
import assert from 'node:assert/strict'
import { Writable } from 'node:stream'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createReferences } from '../server/references.mjs'

// Use a stream instead of a socket so tests can run offline in a sandbox.
async function request(handler, path, { method = 'GET', range } = {}) {
  const headers = {}
  const chunks = []
  const res = new Writable({
    write(chunk, encoding, done) {
      chunks.push(chunk)
      done()
    },
  })
  res.setHeader = (key, value) => {
    headers[key] = value
  }
  res.writeHead = (status, values) => {
    res.statusCode = status
    Object.assign(headers, values)
  }
  const matched = await handler({ method, headers: { range } }, res, new URL(path, 'http://localhost'))
  return { matched, status: res.statusCode, headers, text: Buffer.concat(chunks).toString() }
}

const filename = 'TikTok/Salvos gerais/TT-G001_ação.mp4'
const media = '/refs/TikTok/Salvos%20gerais/TT-G001_a%C3%A7%C3%A3o.mp4'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-catalog-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'references')
  const handler = createReferences(root)
  const folder = join(root, 'Analises/TT-G001')
  await mkdir(join(folder, 'quadros'), { recursive: true })
  await mkdir(join(root, 'TikTok/Salvos gerais'), { recursive: true })
  await writeFile(join(root, filename), '0123456789')
  await writeFile(join(folder, 'quadros/capa.jpg'), 'cover')
  await writeFile(join(folder, 'Ficha.html'), '<h1>Ficha</h1>')
  await writeFile(
    join(root, 'catalogo.json'),
    JSON.stringify([
      {
        id: 'TT-G001',
        plataforma: 'TikTok',
        largura: 1080,
        altura: 1920,
        duracao_s: 68.5,
        autor: 'example',
        url: 'https://www.tiktok.com/@example/video/1',
        arquivo: filename,
        video: 'hevc',
        formato_prioritario: true,
      },
    ]),
  )
  await writeFile(
    join(root, 'Analises/indice.json'),
    JSON.stringify([
      {
        id: 'TT-G001',
        titulo: 'Ação',
        nota_execucao: 6.5,
        tags: ['cor'],
        idioma: 'Português',
        tecnicas: [{ id: 'T01' }, { id: 'T01' }],
      },
    ]),
  )
  await writeFile(
    join(root, 'Analises/tecnicas.json'),
    JSON.stringify([
      {
        id: 'T01',
        nome: 'Cor',
        exemplos: [{ id: 'TT-G001' }, { id: 'TT-G001' }],
      },
    ]),
  )
  return { dir, root, handler }
}

test('integra os índices sem duplicar cartões por ocorrência e serve fichas e capas', async (t) => {
  const { handler, root } = await fixture(t)
  const response = await request(handler, '/api/library')
  assert.equal(response.status, 200)
  assert.equal(response.headers['Content-Length'], Buffer.byteLength(response.text))
  const {
    references: [ref],
    techniques: [tech],
  } = JSON.parse(response.text)
  assert.equal(ref.title, 'Ação')
  assert.equal(ref.score, 6.5)
  assert.equal(ref.video, media)
  assert.equal(ref.duration, 68.5)
  assert.equal(ref.codec, 'hevc')
  assert.equal(ref.priority, true)
  assert.equal(await handler.videoPath(ref.id), await realpath(join(root, filename)))
  assert.deepEqual(ref.techniques, ['T01'])
  assert.equal(tech.sheet, '/refs/Analises/Tecnicas.html#T01')
  assert.deepEqual(tech.examples, ['TT-G001'])
  assert.equal(tech.occurrences, 2)
  assert.equal((await request(handler, ref.poster)).text, 'cover')
  assert.equal((await request(handler, ref.sheet)).text, '<h1>Ficha</h1>')
})

test('preserva os bytes e aceita as faixas do player e HEAD', async (t) => {
  const { handler } = await fixture(t)
  const head = await request(handler, media, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.text, '')
  assert.equal(head.headers['Content-Length'], 10)
  assert.equal(head.headers['Content-Type'], 'video/mp4')
  assert.equal(head.headers['Accept-Ranges'], 'bytes')
  assert.equal((await request(handler, media)).text, '0123456789')
  for (const [range, expected, bounds] of [
    ['bytes=0-1', '01', '0-1'],
    ['bytes=4-', '456789', '4-9'],
    ['bytes=-3', '789', '7-9'],
    ['bytes=8-22', '89', '8-9'],
  ]) {
    const slice = await request(handler, media, { range })
    assert.equal(slice.status, 206)
    assert.equal(slice.text, expected)
    assert.equal(slice.headers['Content-Range'], 'bytes ' + bounds + '/10')
    assert.equal(slice.headers['Content-Length'], expected.length)
  }
  for (const range of ['bytes=10-', 'bytes=5-4', 'bytes=-0', 'bytes=-', 'bytes=1-2,4-6']) {
    const result = await request(handler, media, { range })
    assert.equal(result.status, 416)
    assert.equal(result.headers['Content-Range'], 'bytes */10')
    assert.equal(result.text, '')
  }
})

test('a biblioteca é isolada e só entrega arquivos permitidos', async (t) => {
  const { dir, root, handler } = await fixture(t)
  await writeFile(join(dir, 'outside.html'), 'outside')
  await symlink(join(dir, 'outside.html'), join(root, 'Analises/index.html'))
  await symlink(dir, join(root, 'Piloto'))
  await writeFile(join(dir, 'index.html'), 'outside')
  await writeFile(join(root, 'TikTok/unlisted.mp4'), 'unlisted')
  for (const path of [
    '/refs/Analises/index.html',
    '/refs/Piloto/index.html',
    '/refs/TikTok/unlisted.mp4',
    '/refs/..%2foutside.html',
    '/refs/catalogo.json',
    '/refs/Analises/TT-G001/fake.js',
    '/refs/Analises/TT-G001/fala.vtt',
  ])
    await assert.rejects(request(handler, path), { statusCode: 404 })
  await assert.rejects(handler.videoPath('no-such-id'), { statusCode: 404 })
  await assert.rejects(request(handler, '/refs/%z'), { statusCode: 400 })
  await assert.rejects(request(handler, media, { method: 'POST' }), { statusCode: 405 })
  assert.equal((await request(handler, '/api/channels')).matched, false)
})

test('a ausência de Refs não impede abrir o app', async (t) => {
  const { dir } = await fixture(t)
  const handler = createReferences(join(dir, 'missing'))
  const outcome = JSON.parse((await request(handler, '/api/library')).text)
  assert.deepEqual(outcome.references, [])
  assert.deepEqual(outcome.techniques, [])
  assert.ok(outcome.warning)
})

test('an English catalog and its analysis files work without changing the original archive', async (t) => {
  const { handler, root } = await fixture(t)
  const write = (path, value) => writeFile(join(root, path), JSON.stringify(value))
  const id = 'TT-G001'
  await mkdir(join(root, 'analyses', id, 'frames'), { recursive: true })
  await write('catalog.json', [
    { id, platform: 'TikTok', file: filename, title: 'Original', author: 'example', duration: 68.5 },
  ])
  await write('analyses/index.json', [{ id, title: 'New title', score: 8, techniques: [{ id: 'T01' }] }])
  await write('analyses/techniques.json', [{ id: 'T01', name: 'Colour', examples: [{ id }] }])
  await writeFile(join(root, 'analyses', id, 'frames', 'cover.jpg'), 'updated')
  await writeFile(join(root, 'analyses', id, 'sheet.html'), 'sheet')
  const data = JSON.parse((await request(handler, '/api/library')).text)
  assert.equal(data.references.length, 1)
  const [item] = data.references
  assert.equal(item.title, 'New title')
  assert.equal(item.score, 8)
  assert.equal(data.techniques[0].name, 'Colour')
  assert.equal((await request(handler, item.poster)).text, 'updated')
  assert.equal((await request(handler, item.sheet)).text, 'sheet')
  assert.equal((await request(handler, item.video)).text, '0123456789')
  await write('catalog.json', [])
  await assert.rejects(handler.videoPath(id), { statusCode: 404 })
})
