import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'
import { createProjects } from '../server/projects.mjs'

function client(base) {
  const handle = createProjects(base)
  return async (method, suffix, body, status = method === 'POST' ? 201 : 200) => {
    const payload = typeof body === 'string' ? body : JSON.stringify(body)
    const req = Object.assign(Readable.from(payload ? [Buffer.from(payload)] : []), { method })
    const res = {
      writeHead(code, headers) {
        assert.match(headers['Content-Type'], /^application\/json/)
        this.code = code
      },
      end(data) {
        this.result = JSON.parse(data)
      },
    }
    const url = new URL('/api/channels' + suffix, 'http://localhost')
    assert.equal(await handle(req, res, url), true)
    assert.equal(res.code, status, JSON.stringify(res.result))
    if (status >= 400) assert.ok(res.result.error)
    return res.result
  }
}

async function setup(t) {
  const parent = await mkdtemp(join(tmpdir(), 'motion-projects-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const base = join(parent, 'channels')
  return { base, parent, send: client(base) }
}

test('biblioteca vazia não grava dados e devolve rotas alheias ao servidor', async (t) => {
  const { base, parent, send } = await setup(t)
  assert.deepEqual(await send('GET', ''), [])
  assert.deepEqual(await readdir(parent), [])
  assert.equal(await createProjects(base)({}, {}, new URL('http://localhost/api/refs')), false)
})

test('canal e vídeo sobrevivem à reabertura, com arquivos separados e caminhos estáveis', async (t) => {
  const { base, send } = await setup(t)
  const c = await send('POST', '', { name: '  Órbita / 😀  ', description: 'Um canal' })
  assert.equal(c.language, 'Português')
  assert.equal(c.name, 'Órbita / 😀')
  assert.equal(c.path, 'orbita--' + c.id)
  assert.deepEqual(c.videos, [])
  const collection = '/' + c.id + '/videos'
  const v = await send('POST', collection, { title: '../../Tempo' })
  assert.equal(v.path, c.path + '/videos/tempo--' + v.id)
  assert.equal(v.duration, 70)
  assert.equal(v.format, '9:16')
  assert.equal(v.status, 'draft')
  await send('PATCH', collection + '/' + v.id, {
    title: 'Uma volta',
    status: 'review',
    duration: 80,
    format: '1:1',
  })
  const updated = await send('PATCH', '/' + c.id, { name: 'Outro nome', color: '#123ABC' })
  assert.equal(updated.path, c.path)
  assert.equal(updated.videos[0].path, v.path)
  assert.equal(updated.videos[0].status, 'review')
  assert.deepEqual(await client(base)('GET', ''), [updated])
  const disk = JSON.parse(await readFile(join(base, c.path, 'channel.json'), 'utf8'))
  assert.equal(disk.name, 'Outro nome')
  assert.equal(disk.videos, undefined)
  assert.equal(disk.path, undefined)
  assert.deepEqual((await readdir(join(base, v.path))).sort(), [
    'assets',
    'exports',
    'preview',
    'review',
    'storyboard',
    'versions',
    'video.json',
  ])
  assert.deepEqual(await readdir(join(base, v.path, 'preview')), [])
})

test('arquivamento reversível de canais e vídeos sem apagar arquivos de produção', async (t) => {
  const { base, send } = await setup(t)
  const c = await send('POST', '', { name: 'Sombras' })
  const v = await send('POST', '/' + c.id + '/videos', { title: 'Uma história' })
  const source = join(base, v.path, 'script.txt')
  await writeFile(source, 'Conteúdo')
  for (const archived of [true, false]) {
    await send('PATCH', '/' + c.id + '/videos/' + v.id, { archived })
    await send('PATCH', '/' + c.id, { archived })
    const [entry] = await send('GET', '')
    assert.equal(entry.archived, archived)
    assert.equal(entry.videos[0].archived, archived)
    assert.equal(await readFile(source, 'utf8'), 'Conteúdo')
  }
})

test('dados inválidos, corpos grandes e IDs forjados não alteram a biblioteca', async (t) => {
  const { send } = await setup(t)
  for (const data of [
    '{',
    null,
    [],
    {},
    { name: ' ' },
    { name: 'X', color: 'red' },
    { name: 'X', archived: 1 },
    { name: 'X', path: '../fora' },
    { name: 'X', id: 'falso' },
    '{"name":"X","__proto__":{}}',
  ]) {
    await send('POST', '', data, 400)
  }
  await send('POST', '', 'x'.repeat(65537), 413)
  const c = await send('POST', '', { name: 'Teste' })
  const prefix = '/' + c.id + '/videos'
  for (const invalid of [
    { duration: 0 },
    { duration: 1.5 },
    { duration: '60' },
    { format: 'outro' },
    { status: 'teste' },
  ]) {
    await send('POST', prefix, { title: 'Teste', ...invalid }, 400)
  }
  await send('PATCH', '/..%2Ffora', { name: 'Teste' }, 404)
  await send('DELETE', '/' + c.id, undefined, 405)
  assert.deepEqual(await send('GET', ''), [c])
})

test('edições simultâneas preservam os campos das duas requisições', async (t) => {
  const { send } = await setup(t)
  const c = await send('POST', '', { name: 'Original' })
  const path = '/' + c.id
  await Promise.all([
    send('PATCH', path, { name: 'Novo' }),
    send('PATCH', path, { description: 'Descrição' }),
  ])
  const [entry] = await send('GET', '')
  assert.equal(entry.name, 'Novo')
  assert.equal(entry.description, 'Descrição')
})

test('um arquivo de metadados inválido nunca é sobrescrito', async (t) => {
  const { send, base } = await setup(t)
  const c = await send('POST', '', { name: 'História' })
  const meta = join(base, c.path, 'channel.json')
  await writeFile(meta, '{')
  await send('PATCH', '/' + c.id, { name: 'A' }, 409)
  assert.equal(await readFile(meta, 'utf8'), '{')
})

test('bloqueia links simbólicos na raiz, nos canais, na pasta videos e em metadados', async (t) => {
  const { send, base, parent } = await setup(t)
  const c = await send('POST', '', { name: 'História' })
  const dir = join(base, c.path)
  const outside = join(parent, 'fora')
  await mkdir(outside)
  for (const path of [base, dir, join(dir, 'videos'), join(dir, 'channel.json')]) {
    const original = path + '.original'
    await rename(path, original)
    await symlink(outside, path)
    await send('GET', '', undefined, 409)
    await send('POST', '/' + c.id + '/videos', { title: 'Novo' }, 409)
    await rm(path)
    await rename(original, path)
  }
  assert.deepEqual(await readdir(outside), [])
  assert.deepEqual(await send('GET', ''), [c])
})

test('one identity per channel, no per-channel instruction files or extra skill directory', async (t) => {
  const { base, send } = await setup(t)
  for (const name of ['Science', 'History']) {
    const channel = await send('POST', '', { name })
    const dir = join(base, channel.path)
    assert.deepEqual((await readdir(dir)).sort(), ['SKILL.md', 'channel.json', 'videos'])
    const skill = await readFile(join(dir, 'SKILL.md'), 'utf8')
    assert.match(skill, new RegExp('^---\\nname: channel-' + channel.id + '\\ndescription: '))
    assert.equal(skill.split('---\n').at(-1).trim(), '')
    await send('POST', '/' + channel.id + '/videos', { title: 'Pilot' })
  }
  const files = await readdir(base, { recursive: true })
  assert.deepEqual(
    files.filter((name) => /(^|\/)(AGENTS|CLAUDE)\.md$/i.test(name)),
    [],
  )
  assert.equal(files.filter((name) => name.endsWith('/SKILL.md')).length, 2)
})
