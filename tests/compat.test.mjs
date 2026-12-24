import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { Writable } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompatibility } from '../server/compat.mjs'

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'motion-compat-'))
  const source = join(root, 'vídeo de teste.mp4')
  const cache = join(root, '.studio', 'compat')
  const compat = createCompatibility(cache, async (id) => (id === 'TEST-001' ? source : null))
  t.after(() => rm(root, { recursive: true, force: true }))
  const request = async ({ method = 'GET', headers = {} } = {}, id = 'TEST-001') => {
    const chunks = []
    const req = { method, headers: Object.fromEntries(new Headers(headers)) }
    const res = new Writable({
      write(chunk, encoding, done) {
        chunks.push(chunk)
        done()
      },
    })
    res.headers = new Headers()
    res.setHeader = (key, value) => res.headers.set(key, value)
    res.writeHead = (status, headers) => {
      res.status = status
      for (const [key, value] of Object.entries(headers ?? {})) res.setHeader(key, value)
      return res
    }
    try {
      const url = new URL(`http://localhost/api/compat/${id}.mp4`)
      if (!(await compat(req, res, url))) res.status = 404
    } catch (e) {
      if (!e.statusCode) throw e
      res.status = e.statusCode
    }
    return { status: res.status, headers: res.headers, body: Buffer.concat(chunks) }
  }
  return { root, source, cache, request }
}

test('Cópia de reprodução com vídeo mudo local, cache, intervalo e invalidação', async (t) => {
  const { source, cache, request } = await setup(t)
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=108x192:r=24:d=1',
    '-an',
    '-c:v',
    'mpeg4',
    source,
  ])
  const [head, probe] = await Promise.all([
    request({ method: 'HEAD' }),
    request({ headers: { Range: 'bytes=0-1' } }),
  ])
  assert.equal(head.status, 200)
  assert.equal(probe.status, 206)
  const files = await readdir(cache)
  assert.equal(files.length, 1)
  const output = join(cache, files[0])
  const before = await stat(output)
  assert.equal(Number(head.headers.get('content-length')), before.size)
  assert.equal(probe.headers.get('content-range'), `bytes 0-1/${before.size}`)
  assert.equal(probe.body.byteLength, 2)
  assert.equal(head.body.byteLength, 0)
  const metadata = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', output]),
  )
  assert.equal(metadata.streams.length, 1)
  const [video] = metadata.streams
  assert.equal(video.codec_name, 'h264')
  assert.equal(video.display_aspect_ratio, '9:16')
  assert.equal(Number(video.duration), 1)
  const full = await request()
  assert.equal(full.body.byteLength, before.size)
  assert.equal((await stat(output)).mtimeMs, before.mtimeMs)
  assert.equal((await request({ headers: { Range: 'bytes=999999999-' } })).status, 416)
  await utimes(source, 100, 100)
  assert.equal((await request({ method: 'HEAD' })).status, 200)
  assert.equal((await readdir(cache)).length, 2)
})

test('Limites de rota, links simbólicos e limpeza em caso de falha', async (t) => {
  const { root, source, cache, request } = await setup(t)
  assert.equal((await request({ method: 'POST' })).status, 405)
  assert.equal((await request({}, 'UNKNOWN')).status, 404)
  assert.equal((await request({}, '%2Ftmp')).status, 404)
  const invalid = join(root, 'invalido.mp4')
  await writeFile(invalid, 'invalid')
  await symlink(invalid, source)
  assert.equal((await request()).status, 404)
  await rm(source)
  await writeFile(source, 'invalid')
  const destination = join(root, 'outside')
  await mkdir(destination)
  await symlink(destination, join(root, '.studio'))
  assert.equal((await request()).status, 409)
  assert.deepEqual(await readdir(destination), [])
  await rm(join(root, '.studio'))
  assert.equal((await request()).status, 422)
  assert.deepEqual(await readdir(cache), [])
})
