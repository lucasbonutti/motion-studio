import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { createReview } from '../server/review.mjs'

const minimal = {
  text: 'Antecipar a entrada em dois quadros.',
  frame: 36,
  endFrame: null,
  fps: 23.976,
  scene: 'Nuvens',
  src: 'atlas/intro.html',
  revision: '1f397a',
  mark: null,
}
const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9])
const example = {
  ...minimal,
  endFrame: 41,
  mark: {
    kind: 'element',
    points: [
      [0, 0.3],
      [0.4, 1],
    ],
    selector: '#fundo > path',
    label: 'Céu',
  },
  image: 'data:image/jpeg;base64,' + photo.toString('base64'),
}

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const channel = randomUUID()
  const video = randomUUID()
  const folder = join(root, 'channel--' + channel, 'videos', 'video--' + video)
  await mkdir(folder, { recursive: true })
  const dir = join(folder, 'review')
  const path = join(dir, 'notes.json')
  const base = '/api/review/' + channel + '/' + video
  const handler = createReview(root)

  async function request(method = 'GET', route = base, body) {
    const req = Object.assign(
      Readable.from(
        body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))],
      ),
      { method },
    )
    const res = {
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
      },
      end(value) {
        this.body = typeof value === 'string' ? JSON.parse(value) : value
      },
    }
    assert.equal(await handler(req, res, new URL(route, 'http://localhost')), true)
    return res
  }
  const get = async () => (await request()).body
  const add = async (note) => {
    const response = await request('POST', base, note)
    assert.equal(response.status, 201)
    return response.body
  }
  const edit = async (id, body) => (await request('PATCH', base + '/' + id, body)).body
  return { root, folder, dir, path, base, request, get, add, edit, handler }
}

test('preserva metadados e a captura JPEG da marca original fora da pasta de prévia', async (t) => {
  const { folder, dir, path, base, request, add, edit, get } = await setup(t)
  assert.deepEqual(await get(), { notes: [], path })
  assert.deepEqual(await readdir(folder), [])
  const first = await add(example)
  const [note] = first.notes
  const filename = note.id + '.jpg'
  assert.equal(note.status, 'pending')
  assert.equal(note.image, base + '/' + filename)
  assert.deepEqual(await get(), first)
  assert.deepEqual(await readdir(folder), ['review'])
  const local = JSON.parse(await readFile(path, 'utf8'))
  assert.deepEqual(local.notes, [{ ...note, image: filename }])
  assert.deepEqual(await readFile(join(dir, filename)), photo)
  const response = await request('GET', note.image)
  assert.equal(response.headers['Content-Type'], 'image/jpeg')
  assert.deepEqual(response.body, photo)
  assert.equal((await request('HEAD', note.image)).body, undefined)
  for (const status of ['revised', 'approved', 'deleted', 'pending']) {
    const after = await edit(note.id, { status })
    assert.equal(after.notes[0].status, status)
    assert.deepEqual(await get(), after)
  }
  const changed = (await edit(note.id, { text: 'Antecipar um quadro.' })).notes[0]
  assert.deepEqual(changed, { ...note, text: 'Antecipar um quadro.', updatedAt: changed.updatedAt })
  const second = await add(minimal)
  assert.equal(second.notes.length, 2)
  assert.equal(second.notes[1].image, undefined)
  assert.deepEqual((await request('GET', note.image)).body, photo)
})

test('salvamentos simultâneos preservam todas as anotações e aceitam diferentes marcações', async (t) => {
  const { dir, get, add, edit } = await setup(t)
  const marks = [
    { kind: 'pin', points: [[0.5, 0.5]] },
    {
      kind: 'circle',
      points: [
        [0, 1],
        [1, 0],
      ],
    },
    {
      kind: 'arrow',
      points: [
        [0, 0],
        [1, 1],
      ],
    },
    {
      kind: 'pen',
      points: [
        [0, 0],
        [0.32, 0.64],
        [0.9, 1],
      ],
    },
  ]
  await Promise.all(marks.map((mark) => add({ ...minimal, mark })))
  const { notes } = await get()
  assert.equal(notes.length, 4)
  const ids = notes.map((note) => note.id)
  assert.equal(new Set(ids).size, 4)
  await Promise.all([
    edit(ids[0], { status: 'approved' }),
    edit(ids[0], { text: 'Muito bom.' }),
    add(minimal),
  ])
  const after = await get()
  assert.equal(after.notes.length, 5)
  assert.equal(after.notes[0].status, 'approved')
  assert.equal(after.notes[0].text, 'Muito bom.')
  assert.deepEqual(await readdir(dir), ['notes.json'])
})

test('recusa corpos, coordenadas, imagens, tempos, campos protegidos e métodos inválidos', async (t) => {
  const { handler, request, folder, base, add, edit, get } = await setup(t)
  assert.equal(await handler({}, {}, new URL('http://localhost/api/channels')), false)
  await assert.rejects(request('POST', base, '{'), { statusCode: 400 })
  await assert.rejects(request('PATCH', base, {}), { statusCode: 405 })
  await assert.rejects(request('GET', base + '/../arquivo'), { statusCode: 404 })
  await assert.rejects(request('GET', base + '/..%2fnota.jpg'), { statusCode: 404 })
  await assert.rejects(request('GET', base + '/' + randomUUID() + '.jpg'), { statusCode: 404 })
  for (const invalid of [
    { text: ' ' },
    { text: 'a'.repeat(5001) },
    { frame: -1 },
    { frame: 4.2 },
    { fps: 0 },
    { endFrame: 12 },
    { revision: null },
    { status: 'approved' },
    { id: randomUUID() },
    { image: 'file:///tmp/quadro.jpg' },
    { image: 'data:image/jpeg;base64,SGVsbG8=' },
    { mark: { kind: 'pin', points: [[0, 2]] } },
    { mark: { kind: 'pin', points: [['0', 1]] } },
    { mark: { kind: 'pin', points: [[0, null]] } },
    { mark: { kind: 'arrow', points: [[1, 0]] } },
    { mark: { kind: 'pen', points: [] } },
    { mark: { kind: 'unknown', points: [[0, 0]] } },
    { mark: { ...example.mark, selector: 1 } },
  ]) {
    await assert.rejects(add({ ...minimal, ...invalid }), { statusCode: 400 })
  }
  await assert.rejects(add({ ...minimal, image: 'x'.repeat(6 * 1024 * 1024) }), { statusCode: 413 })
  assert.deepEqual(await readdir(folder), [])
  const first = await add(minimal)
  const [note] = first.notes
  await assert.rejects(edit(randomUUID(), { status: 'pending' }), { statusCode: 404 })
  for (const patch of [{}, { frame: 1 }, { id: note.id }, { text: '\n ' }, { status: 'done' }])
    await assert.rejects(edit(note.id, patch), { statusCode: 400 })
  assert.deepEqual(await get(), first)
})

test('não sobrescreve dados inválidos em disco ou arquivos sob links', async (t) => {
  const { get, add, path, dir, root, request } = await setup(t)
  const [note] = (await add(example)).notes
  const file = join(dir, note.id + '.jpg')
  const outside = join(root, 'outro')
  await rename(file, outside)
  await symlink(outside, file)
  await assert.rejects(request('GET', note.image), { statusCode: 409 })
  await rm(file)
  await link(outside, file)
  await assert.rejects(request('GET', note.image), { statusCode: 409 })
  for (const content of ['{', '{}', '{"notes":[{}]}', JSON.stringify({ notes: [note] })]) {
    await writeFile(path, content)
    await assert.rejects(add(minimal), { statusCode: 409 })
    assert.equal(await readFile(path, 'utf8'), content)
  }
  await rm(path)
  await symlink(outside, path)
  await assert.rejects(get(), { statusCode: 409 })
  await assert.rejects(add(minimal), { statusCode: 409 })
  assert.deepEqual(await readFile(outside), photo)
  await rename(dir, dir + '-backup')
  await symlink(dirname(dir), dir)
  await assert.rejects(add(minimal), { statusCode: 409 })
})
