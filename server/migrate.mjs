// One-time, offline layout upgrade. Rename in place to keep preview and storyboard
// fingerprints intact. Preflight the entire data directory before the first write.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { join, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { folderName, legacyStatuses, videoFolders } from './projects.mjs'
import { channelHeader } from './production.mjs'

async function info(path) {
  return lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
}

async function directory(path) {
  const stat = await info(path)
  if (stat && !stat.isDirectory()) throw Error('Expected local directory at ' + path)
  return !!stat
}

async function file(path) {
  const stat = await info(path)
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error('Expected unlinked file at ' + path)
  return !!stat
}

async function unused(path) {
  if (await info(path)) throw Error('Migration would overwrite ' + path)
}

export async function migrate(data, { dryRun = false } = {}) {
  const old = join(data, 'Canais')
  const channels = join(data, 'channels')
  const operations = []
  const add = (path, run, undo) => operations.push({ name: relative(data, path), run, undo })
  async function ensure(path) {
    if (!(await directory(path)))
      add(
        path,
        () => mkdir(path, { mode: 0o700 }),
        () => rmdir(path),
      )
  }
  async function move(from, to, isDir = false) {
    if (!(await (isDir ? directory(from) : file(from)))) return
    await unused(to)
    add(
      to,
      async () => {
        await unused(to)
        await rename(from, to)
      },
      () => rename(to, from),
    )
  }
  async function replace(path, contents) {
    const temporary = path + '.' + randomUUID()
    try {
      await writeFile(temporary, contents, { flag: 'wx', mode: 0o600, flush: true })
      await rename(temporary, path)
    } finally {
      await unlink(temporary).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
    }
  }
  async function edit(path, change) {
    if (!(await file(path))) return
    const before = await readFile(path, 'utf8')
    const after = change(before)
    if (before === after) return
    add(
      path,
      async () => {
        if ((await readFile(path, 'utf8')) !== before)
          throw Error('File changed during migration ' + path)
        await replace(path, after)
      },
      () => replace(path, before),
    )
  }
  const reviewNames = new Map([
    ['notas.json', 'notes.json'],
    ['agora.json', 'current.json'],
    ['agora.jpg', 'current.jpg'],
  ])
  async function video(dir) {
    await directory(dir)
    await edit(join(dir, 'video.json'), (raw) => {
      const record = JSON.parse(raw)
      if (!legacyStatuses.has(record.status)) return raw
      record.status = legacyStatuses.get(record.status)
      return JSON.stringify(record, null, 2) + '\n'
    })
    for (const [from, to] of [
      ['roteiro.txt', 'script.txt'],
      ['falas.json', 'speech.json'],
      ['storyboard-aprovacao.json', 'storyboard-approval.json'],
    ])
      await move(join(dir, from), join(dir, to))
    const review = join(dir, 'revisao')
    const hasReview = await directory(review)
    if (hasReview) {
      await edit(join(review, 'agora.json'), (raw) =>
        raw.replace(/("image"\s*:\s*)"agora\.jpg"/, '$1"current.jpg"'),
      )
      for (const name of await readdir(review)) {
        const target = reviewNames.get(name) ?? name.replace(/-marcada\.jpg$/, '-marked.jpg')
        if (name !== target) await move(join(review, name), join(review, target))
      }
      await move(review, join(dir, 'review'), true)
    }
    const archive = join(dir, 'versoes')
    const hasVersions = await directory(archive)
    for (const folder of videoFolders) {
      if ((folder === 'review' && hasReview) || (folder === 'versions' && hasVersions)) continue
      await ensure(join(dir, folder))
    }
    if (hasVersions) {
      for (const id of await readdir(archive)) {
        if (!/^[a-f0-9-]{36}$/.test(id)) continue
        const version = join(archive, id)
        await directory(version)
        await move(join(version, 'versao.json'), join(version, 'version.json'))
        await move(join(version, 'exportacao.json'), join(version, 'export.json'))
        await move(join(version, 'final.mp4'), join(dir, 'exports', id + '.mp4'))
      }
      await move(archive, join(dir, 'versions'), true)
    }
    // Legacy preview assets (including embedded narration) may be referenced by
    // user code or a manifest. The player still understands those filenames.
  }

  if (await directory(old)) {
    await ensure(channels)
    const existing = new Set(
      ((await directory(channels)) ? await readdir(channels) : []).map(
        (name) => folderName.exec(name)?.[1],
      ),
    )
    for (const name of await readdir(old)) {
      const id = folderName.exec(name)?.[1]
      if (!id) continue
      if (existing.has(id)) throw Error('Duplicate channel ID ' + id)
      existing.add(id)
      const dir = join(old, name)
      await directory(dir)
      await move(join(dir, 'canal.json'), join(dir, 'channel.json'))
      const identity = join(dir, 'identidade')
      const target = join(dir, 'SKILL.md')
      if ((await directory(identity)) && (await file(join(identity, 'SKILL.md')))) {
        const skill = join(identity, 'SKILL.md')
        const previous = `---\nname: identidade\ndescription: Identidade visual aprovada para produzir vídeos do canal ${id} no Motion Studio.\n---\n\n`
        await edit(skill, (raw) =>
          raw.startsWith(previous) ? channelHeader(id) + raw.slice(previous.length) : raw,
        )
        await move(skill, target)
        if ((await readdir(identity)).length === 1)
          add(
            identity,
            () => rmdir(identity),
            () => mkdir(identity, { mode: 0o700 }),
          )
      } else if (!(await file(target))) {
        add(
          target,
          () => writeFile(target, channelHeader(id), { flag: 'wx', mode: 0o600 }),
          () => unlink(target),
        )
      }
      const videos = join(dir, 'videos')
      if (!(await directory(videos))) throw Error('Missing videos folder in ' + dir)
      for (const item of await readdir(videos))
        if (folderName.test(item)) await video(join(videos, item))
      await move(dir, join(channels, name), true)
    }
    if ((await readdir(old)).every((name) => folderName.test(name)))
      add(
        old,
        () => rmdir(old),
        () => mkdir(old, { mode: 0o700 }),
      )
  }
  // Preserve reference originals and their relative links as an opaque, read-only collection.
  await move(join(data, 'Refs'), join(data, 'references'), true)
  const done = []
  if (!dryRun) {
    try {
      for (const operation of operations) {
        await operation.run()
        done.push(operation)
      }
    } catch (error) {
      for (const item of done.reverse()) await item.undo()
      throw error
    }
  }
  return operations.map((o) => o.name)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(process.env.STUDIO_DATA || fileURLToPath(new URL('../', import.meta.url)))
  const dryRun = process.argv.includes('--dry-run')
  const entries = await migrate(root, { dryRun })
  console.log(dryRun ? 'Planned changes' : 'Applied changes', entries.length)
  for (const file of entries) console.log(file)
}
