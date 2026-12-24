import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  link,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createProduction, prepareChannelSkill } from '../server/production.mjs'

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'ms-production-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const base = join(root, 'channels')
  const channel = randomUUID()
  const c = '/api/production/' + channel
  const video = randomUUID()
  const v = c + '/' + video
  const owner = join(base, 'channel--' + channel)
  const dir = join(owner, 'videos', 'video--' + video)
  await mkdir(dir, { recursive: true })
  const route = createProduction(base)
  async function send(key, body, method = body ? 'POST' : 'GET', handler = route) {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method })
    const res = {
      writeHead(code, headers) {
        this.status = code
        this.type = headers['Content-Type']
      },
      end(data) {
        this.data = Buffer.isBuffer(data) ? data : JSON.parse(data)
      },
    }
    const ok = await handler(req, res, new URL(key, 'http://localhost'))
    if (!ok) return false
    assert.equal(res.status, 200)
    return res.data
  }
  return { root, base, owner, dir, channel, c, v, send }
}

test('skill local, criação sob demanda, edição concorrente e preservação do cabeçalho de autoria', async (t) => {
  const { base, owner, channel, c, v, send } = await setup(t)
  const first = await send(c)
  assert.equal(first.version, null)
  assert.ok((await readFile(first.starterPath, 'utf8')).startsWith('---'))
  assert.deepEqual(await readdir(owner), ['videos'])
  await prepareChannelSkill(owner, channel)
  const empty = await send(c)
  assert.equal(empty.identity, '')
  assert.equal((await send(v)).hasIdentity, false)
  const saved = await send(c, { action: 'identity', text: 'Paleta quente', version: empty.version })
  assert.equal(saved.identity, 'Paleta quente')
  assert.equal((await send(v)).hasIdentity, true)
  assert.equal((await send(c, { action: 'prepare' })).version, saved.version)
  assert.deepEqual(await send(c, null, 'GET', createProduction(base)), saved)
  const header = '---\nname: identidade\ndescription: Meu canal\n---\n'
  await writeFile(saved.skillPath, header + 'Interpretação do diretor')
  await assert.rejects(send(c, { action: 'identity', version: saved.version, text: 'Antiga' }), {
    statusCode: 409,
  })
  const external = await send(c)
  assert.equal(external.identity, 'Interpretação do diretor')
  await send(c, { action: 'identity', version: external.version, text: 'Nova direção' })
  assert.equal(await readFile(external.skillPath, 'utf8'), header + '\nNova direção\n')
})

test('roteiro do vídeo não modifica a voz nem substitui um texto atualizado fora do estúdio', async (t) => {
  const { dir, v, send } = await setup(t)
  await mkdir(join(dir, 'preview'))
  await writeFile(join(dir, 'preview', 'narration.wav'), 'Voz')
  const result = await send(v, { action: 'script', version: null, text: 'Teste 1' })
  assert.equal(await readFile(join(dir, 'script.txt'), 'utf8'), 'Teste 1')
  const results = await Promise.allSettled(
    ['A', 'B'].map((text) => send(v, { action: 'script', text, version: result.scriptVersion })),
  )
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(results.find((x) => x.status === 'rejected').reason.statusCode, 409)
  await writeFile(join(dir, 'script.txt'), 'Atualizado')
  await assert.rejects(send(v, { action: 'script', text: 'Perdido', version: result.scriptVersion }), {
    statusCode: 409,
  })
  assert.equal((await send(v)).script, 'Atualizado')
  assert.equal(await readFile(join(dir, 'preview', 'narration.wav'), 'utf8'), 'Voz')
})

test('aprovação fica vinculada à amostra revisada, inclusive após reinício e substituição com nome igual', async (t) => {
  const { base, dir, v, send } = await setup(t)
  const start = await send(v, { action: 'prepare' })
  assert.equal(start.approvedAt, null)
  assert.equal(start.folder, join(dir, 'storyboard'))
  await assert.rejects(send(v, { action: 'approve', revision: start.revision }), { statusCode: 400 })
  const { folder } = start
  for (const name of ['10.png', '2.png', '.cache.jpg', 'script.txt', '1.jpg'])
    await writeFile(join(folder, name), name)
  const board = await send(v)
  assert.deepEqual(
    board.images.map((i) => i.name),
    ['1.jpg', '2.png', '10.png'],
  )
  assert.deepEqual(await send(board.images[1].src), Buffer.from('2.png'))
  const approval = await send(v, { action: 'approve', revision: board.revision })
  assert.ok(approval.approvedAt)
  assert.equal((await send(v, null, 'GET', createProduction(base))).approvedAt, approval.approvedAt)
  await writeFile(join(folder, '1.jpg'), 'Nova proposta')
  const update = await send(v)
  assert.notEqual(update.revision, board.revision)
  assert.equal(update.approvedAt, null)
  assert.equal(update.changed, true)
  await assert.rejects(send(board.images[1].src), { statusCode: 404 })
  await assert.rejects(send(v, { action: 'approve', revision: board.revision }), { statusCode: 409 })
  await send(v, { action: 'approve', revision: update.revision })
  const reopened = await send(v, { action: 'reopen', revision: update.revision })
  assert.equal(reopened.approvedAt, null)
  assert.equal(reopened.changed, false)
  assert.deepEqual((await send(v)).images, update.images)
})

test('a produção rejeita rotas cruzadas, links simbólicos, arquivos vinculados e dados inválidos', async (t) => {
  const { root, owner, dir, v, c, send } = await setup(t)
  assert.equal(await send('/api/other'), false)
  await assert.rejects(send(c + '/foo'), { statusCode: 404 })
  await assert.rejects(send(v, { action: 'identity' }), { statusCode: 400 })
  await assert.rejects(send(c, { action: 'script' }), { statusCode: 400 })
  await assert.rejects(send(v, null, 'PATCH'), { statusCode: 405 })
  await assert.rejects(send(v, { action: 'script', text: 'a'.repeat(1024 * 1024) }), { statusCode: 413 })
  const { folder } = await send(v, { action: 'prepare' })
  const outside = join(root, 'externo')
  await mkdir(outside)
  await writeFile(join(outside, 'segredo'), 'segredo')
  for (const path of [
    join(owner, 'SKILL.md'),
    folder,
    join(dir, 'script.txt'),
    join(folder, 'img.png'),
  ]) {
    const stash = path + '.original'
    const exists = await rename(path, stash).then(
      () => true,
      (e) => {
        if (e.code !== 'ENOENT') throw e
        return false
      },
    )
    await symlink(outside, path)
    await assert.rejects(send(v, { action: 'prepare' }), { statusCode: 409 })
    await rm(path)
    if (exists) await rename(stash, path)
  }
  await link(join(outside, 'segredo'), join(folder, 'a.png'))
  await assert.rejects(send(v), { statusCode: 409 })
  assert.deepEqual(await readdir(outside), ['segredo'])
})
