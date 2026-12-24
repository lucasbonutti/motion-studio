import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { renderMovie, probe, hasAudioSignal } from '../server/render.mjs'
import { manifest as readPreview } from '../server/preview.mjs'

function ffmpeg(...args) {
  return execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
}
async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), 'motion-render-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'preview')
  const cache = join(base, 'cache')
  await mkdir(root)
  await mkdir(cache)
  const source = join(root, 'video.mp4')
  const output = join(base, 'final.mp4')
  const manifest = { fps: 24, scenes: [{ start: 0, src: 'video.mp4' }] }
  const options = { root, cache, output, manifest, format: '9:16', seconds: 0.5 }
  const createClip = (color = 'red', size = '1080x1920') =>
    ffmpeg(
      '-f',
      'lavfi',
      '-i',
      'color=c=' + color + ':s=' + size + ':r=24',
      '-frames:v',
      '12',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      source,
    )
  return { base, root, cache, source, output, manifest, options, createClip }
}

test('preserva byte a byte um MP4 compatível e valida os quadros', async (t) => {
  const { source, output, options, createClip } = await setup(t)
  createClip()
  const updates = []
  const metrics = await renderMovie({ ...options, progress: (n) => updates.push(n) })
  assert.deepEqual(metrics, { mode: 'copy', width: 1080, height: 1920, fps: 24, frames: 12, reused: 0 })
  assert.deepEqual(await readFile(output), await readFile(source))
  assert.deepEqual(
    updates,
    updates.toSorted((a, b) => a - b),
  )
  assert.equal(updates.at(-1), 1)
})

test('mantém a resolução 4K de uma cena com o enquadramento correto', async (t) => {
  const { options, source, output } = await setup(t)
  ffmpeg(
    '-f',
    'lavfi',
    '-i',
    'color=c=navy:s=3840x2160:r=24',
    '-frames:v',
    '2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    source,
  )
  const [track] = await probe(source)
  assert.equal(track.avg_frame_rate, '24/1')
  assert.equal(track.width, 3840)
  const info = await renderMovie({ ...options, format: '16:9', seconds: 2 / 24 })
  assert.equal(info.mode, 'copy')
  assert.equal(info.width, 3840)
  assert.equal(info.height, 2160)
  assert.deepEqual(await readFile(output), await readFile(source))
})

test('usa somente a narração indicada e mantém o vídeo H.264 original', async (t) => {
  const { base, root, source, output, options, createClip } = await setup(t)
  createClip()
  const audio = join(root, 'voz.wav')
  // A half-second silent fixture. Only the file selected in the manifest becomes the audio track.
  ffmpeg('-f', 's16le', '-ar', '48000', '-ac', '1', '-i', '/dev/zero', '-t', '0.5', audio)
  const frames = (file) => ffmpeg('-i', file, '-map', '0:v:0', '-c:v', 'copy', '-f', 'h264', 'pipe:1')
  const streams = (file) =>
    execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file],
      { encoding: 'utf8' },
    ).trim()
  const result = await renderMovie({
    ...options,
    manifest: { ...options.manifest, narration: 'voz.wav' },
  })
  assert.equal(result.mode, 'remux')
  assert.deepEqual(frames(output), frames(source))
  assert.equal(streams(output), 'video\naudio')
  const silent = join(base, 'silencioso.mp4')
  const stripped = await renderMovie({
    ...options,
    root: base,
    output: silent,
    manifest: { fps: 24, scenes: [{ start: 0, src: 'final.mp4' }] },
  })
  assert.equal(stripped.mode, 'remux')
  assert.equal(streams(silent), 'video')

  // Delivering one finished MP4 without a manifest preserves a pre-mixed soundtrack.
  await writeFile(source, await readFile(output))
  const native = await readPreview(root, '')
  assert.equal(native.embeddedAudio, 'video.mp4')
  const withMix = join(base, 'com-mix.mp4')
  const mix = await renderMovie({ ...options, manifest: native, output: withMix })
  assert.equal(mix.mode, 'copy')
  assert.deepEqual(await readFile(withMix), await readFile(output))
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ narration: null }))
  assert.equal((await readPreview(root, '')).embeddedAudio, undefined)
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ narration: 'voz.wav' }))
  const priority = await readPreview(root, '')
  assert.equal(priority.embeddedAudio, undefined)
  assert.equal(priority.narration, 'voz.wav')
})

test('ajusta duração, corte e formato e invalida o cache por conteúdo', async (t) => {
  const { base, root, source, options, createClip } = await setup(t)
  createClip('yellow', '320x240')
  await writeFile(join(root, 'amarelo.mp4'), await readFile(source))
  createClip('red', '320x240')
  const clips = {
    ...options,
    seconds: 1.001,
    format: '1:1',
    manifest: {
      fps: 29.97,
      scenes: [
        { src: 'amarelo.mp4', start: 0 },
        { src: 'video.mp4', start: 0.25 },
      ],
    },
  }
  const first = await renderMovie(clips)
  assert.deepEqual(first, {
    mode: 'render',
    width: 1080,
    height: 1080,
    fps: 29.97,
    frames: 30,
    reused: 0,
  })
  const second = await renderMovie({ ...clips, output: join(base, 'segundo.mp4') })
  assert.equal(second.reused, 2)
  createClip('blue', '320x240')
  const third = await renderMovie({ ...clips, output: join(base, 'terceiro.mp4') })
  assert.equal(third.reused, 1)
})

test('rejeita fonte ausente, corrompida e URLs fora do servidor local', async (t) => {
  const { options, source, cache } = await setup(t)
  await writeFile(source, 'incompleto')
  await assert.rejects(renderMovie(options), /mídia/)
  await assert.rejects(renderMovie({ ...options, manifest: { fps: 24, scenes: [] } }), /cenas/)
  await assert.rejects(
    renderMovie({
      ...options,
      origin: 'https://example.test',
      manifest: { fps: 24, scenes: [{ start: 0, src: 'index.html' }] },
    }),
    /Endereço/,
  )
  assert.deepEqual(await readdir(cache), [])
})

// Start the local studio and Chrome only for an explicit integration test.
test(
  'HTML, JS, foto e vídeo passam pelo mesmo relógio e preservam as cores',
  { skip: process.env.STUDIO_RENDER_CHROME !== '1' },
  async (t) => {
    const { studio } = await import('../server/start.mjs')
    const { options, root, base, createClip, output } = await setup(t)
    const server = studio({
      demoPath: root,
      channelsPath: join(base, 'channels'),
      refsPath: join(base, 'empty'),
    })
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    createClip('blue', '180x320')
    await writeFile(
      join(root, 'index.html'),
      '<html><body><script>window.renderFrame=({frame})=>document.body.style.background=frame?"lime":"red"</script></body></html>',
    )
    await writeFile(
      join(root, 'scene.js'),
      'export default function({ctx,globalTime,width,height}){ctx.fillStyle=globalTime===0.25?"#ff0":"#fff";ctx.fillRect(0,0,width,height)}',
    )
    ffmpeg('-f', 'lavfi', '-i', 'color=c=black:s=180x320', '-frames:v', '1', join(root, 'fundo.png'))
    await writeFile(
      join(root, 'manifest.json'),
      JSON.stringify({
        fps: 8,
        scenes: ['index.html', 'scene.js', 'fundo.png', 'video.mp4'].map((src, i) => ({
          start: i / 4,
          src,
        })),
      }),
    )
    const manifest = await (await fetch(origin + '/api/preview/demo/manifest')).json()
    const result = await renderMovie({ ...options, origin, manifest, seconds: 1 })
    assert.equal(result.frames, 8)
    const pixels = ffmpeg(
      '-i',
      output,
      '-vf',
      'scale=1:1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    )
    const bits = [...pixels].map((x) => Number(x > 128)).join('')
    assert.equal(bits, '100' + '010' + '110' + '111' + '000' + '000' + '001' + '001')
  },
)

// RMS of a stretch of the exported sound, in dB, for one frequency band.
function level(file, start, duration, frequency) {
  const raw = execFileSync(
    'ffmpeg',
    [
      ...['-v', 'error', '-i', file, '-ss', String(start), '-t', String(duration)],
      ...['-af', 'bandpass=f=' + frequency + ':width_type=h:w=60', '-ac', '1'],
      ...['-ar', '48000', '-f', 'f32le', '-'],
    ],
    { maxBuffer: 1 << 26 },
  )
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
  const sum = samples.reduce((total, n) => total + n * n, 0)
  return 10 * Math.log10(sum / samples.length + 1e-12)
}

test('mistura música e efeitos no instante e no volume pedidos, sem alterar a narração', async (t) => {
  const { root, options, output, createClip } = await setup(t)
  createClip()
  const tone = (name, frequency, seconds) =>
    ffmpeg(
      ...['-f', 'lavfi', '-i', 'sine=frequency=' + frequency + ':sample_rate=48000:duration=' + seconds],
      join(root, name),
    )
  tone('narration.wav', 300, 0.5)
  assert(await hasAudioSignal(join(root, 'narration.wav')))
  await renderMovie({ ...options, manifest: { ...options.manifest, narration: 'narration.wav' } })
  const alone = level(output, 0.05, 0.15, 300)
  const onset = level(output, 0, 0.004, 300)
  await rm(output)
  tone('music.wav', 1200, 3)
  tone('impacto.wav', 5000, 0.2)
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({
      fps: 24,
      scenes: [{ start: 0, src: 'video.mp4' }],
      audio: [
        { kind: 'music', src: 'music.wav', volume: 0.5 },
        { kind: 'effect', title: 'Impacto', src: 'impacto.wav', start: 0.25, volume: 1 },
      ],
    }),
  )
  const manifest = await readPreview(root, '')
  const metrics = await renderMovie({ ...options, manifest })
  assert.equal(metrics.mode, 'remux')
  const sounds = (await probe(output)).filter((s) => s.codec_type === 'audio')
  assert.equal(sounds.length, 1)
  // Same voice, music 6 dB below it, and the effect only after its start.
  assert(
    Math.abs(level(output, 0, 0.004, 300) - onset) < 5,
    'O limitador não deve atrasar o começo da voz',
  )
  assert(Math.abs(level(output, 0.05, 0.15, 300) - alone) < 0.6)
  assert(Math.abs(level(output, 0.05, 0.15, 1200) - alone + 6) < 1)
  assert(level(output, 0.05, 0.15, 5000) < alone - 40)
  assert(Math.abs(level(output, 0.29, 0.12, 5000) - alone) < 1.5)
})
