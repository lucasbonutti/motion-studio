import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { migrate } from '../server/migrate.mjs'
import { manifest } from '../server/preview.mjs'
import { readVideo } from '../server/projects.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-migrate-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const channel = 'science--' + randomUUID()
  const video = randomUUID()
  const version = randomUUID()
  const old = join(root, 'Canais', channel)
  const folder = join(old, 'videos', 'sky--' + video)
  const archive = join(folder, 'versoes', version)
  const skill = '---\nname: science\ndescription: Custom identity\n---\n\nKeep this exactly.\n'
  await mkdir(join(old, 'identidade'), { recursive: true })
  await writeFile(join(old, 'identidade', 'SKILL.md'), skill)
  await writeFile(join(old, 'canal.json'), '{}')
  await mkdir(join(folder, 'revisao'), { recursive: true })
  await mkdir(join(archive, 'preview'), { recursive: true })
  await writeFile(join(archive, 'preview', 'cena.js'), 'legacy')
  await writeFile(join(archive, 'versao.json'), '{}')
  await writeFile(join(archive, 'exportacao.json'), '{}')
  await writeFile(join(archive, 'final.mp4'), 'unchanged')
  await writeFile(
    join(folder, 'video.json'),
    JSON.stringify({
      id: video,
      title: 'Céu',
      description: '',
      status: 'Em revisão',
      format: '9:16',
      duration: 70,
      archived: false,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    }),
  )
  await writeFile(join(folder, 'roteiro.txt'), 'script')
  await writeFile(join(folder, 'revisao', 'agora.json'), '{"image":"agora.jpg"}')
  await writeFile(join(folder, 'revisao', 'agora.jpg'), 'frame')
  await writeFile(join(folder, 'revisao', 'notas.json'), '{"notes":[]}')
  await writeFile(join(folder, 'revisao', 'abc-marcada.jpg'), 'marked')
  await mkdir(join(root, 'Refs'))
  await writeFile(join(root, 'Refs', 'catalogo.json'), '[]')
  await mkdir(join(root, 'channels'))
  const target = join(root, 'channels', channel)
  return {
    root,
    old,
    folder,
    version,
    archive,
    skill,
    video,
    target,
    output: join(target, 'videos', 'sky--' + video),
  }
}

test('upgrade keeps channel identity, notes, footage, revision fingerprints and stable IDs', async (t) => {
  const { root, old, archive, output, target, version, skill, video } = await fixture(t)
  const before = await manifest(join(archive, 'preview'), '')
  const plan = await migrate(root, { dryRun: true })
  assert.equal(await readFile(join(old, 'identidade', 'SKILL.md'), 'utf8'), skill)
  assert.deepEqual(await migrate(root), plan)
  assert.deepEqual(await migrate(root), [])
  assert.deepEqual((await readdir(target)).sort(), ['SKILL.md', 'channel.json', 'videos'])
  assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), skill)
  assert.equal((await readdir(join(root, 'channels'))).length, 1)
  assert.equal(await readFile(join(root, 'references', 'catalogo.json'), 'utf8'), '[]')
  assert.equal(await readFile(join(output, 'script.txt'), 'utf8'), 'script')
  assert.equal((await readVideo(output, video)).status, 'review')
  assert.equal(await readFile(join(output, 'review', 'notes.json'), 'utf8'), '{"notes":[]}')
  assert.equal(await readFile(join(output, 'review', 'abc-marked.jpg'), 'utf8'), 'marked')
  const pointer = JSON.parse(await readFile(join(output, 'review', 'current.json')))
  assert.equal(await readFile(join(output, 'review', pointer.image), 'utf8'), 'frame')
  assert.equal(await readFile(join(output, 'exports', version + '.mp4'), 'utf8'), 'unchanged')
  const after = await manifest(join(output, 'versions', version, 'preview'), '')
  assert.equal(after.revision, before.revision)
  assert.equal(after.scenes[0].src, 'cena.js')
})

test('conflicts and symbolic links stop the upgrade before any changes', async (t) => {
  const { root, old, folder, skill } = await fixture(t)
  const destination = join(folder, 'script.txt')
  await writeFile(destination, 'newer')
  await assert.rejects(migrate(root), /overwrite/)
  assert.equal(await readFile(destination, 'utf8'), 'newer')
  await rm(destination)
  await symlink(join(root, 'Refs'), join(folder, 'exports'))
  await assert.rejects(migrate(root), /local directory/)
  assert.equal(await readFile(join(old, 'identidade', 'SKILL.md'), 'utf8'), skill)
  assert.equal(await readFile(join(folder, 'roteiro.txt'), 'utf8'), 'script')
  assert.deepEqual(await readdir(join(root, 'channels')), [])
})
