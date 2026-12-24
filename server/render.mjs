import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, open, rename, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
const fdInput = (fd) => ['-protocol_whitelist', 'fd', '-fd', String(fd), '-i', 'fd:']
const pipeInput = ['-protocol_whitelist', 'pipe']
const nativeVideo = /\.(mp4|mov|webm|m4v)$/i
const photo = /\.(jpg|jpeg|bmp|png)$/i
const encode = [
  '-an',
  '-c:v',
  'libx264',
  '-crf',
  '15',
  '-preset',
  'medium',
  '-bf',
  '0',
  '-pix_fmt',
  'yuv420p',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-f',
  'h264',
]

async function localFile(file) {
  const handle = await open(file, readFlags)
  const stat = await handle.stat().catch(async (err) => {
    await handle.close()
    throw err
  })
  if (!stat.isFile() || stat.nlink !== 1) {
    await handle.close()
    throw Error('A exportação exige arquivos locais sem vínculos.')
  }
  return handle
}

// FFmpeg receives user media on preopened, seekable descriptors. Never let a playlist
// or a container choose another path or network protocol on the server.
async function run(args, files = [], input, probe = false) {
  const handles = []
  let child
  try {
    for (const file of files) handles.push(await localFile(file))
    child = spawn(
      probe ? 'ffprobe' : 'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', ...(probe ? [] : ['-n', '-xerror']), ...args],
      { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe', ...handles.map((h) => h.fd)] },
    )
    let errors = '',
      stdout = ''
    child.stderr.on('data', (d) => {
      if (errors.length < 1500) errors += d
    })
    child.stdout.on('data', (d) => {
      if (stdout.length < 1024 * 1024) stdout += d
    })
    const complete = new Promise((ok, fail) => {
      child.once('error', fail)
      child.once('close', (code) => {
        if (code !== 0 || (probe && errors))
          fail(Error('Falha ao processar a mídia. ' + errors.trim().slice(0, 500)))
        else ok()
      })
    })
    await Promise.all([complete, ...(input ? [pipeline(input, child.stdin)] : [])])
    return stdout
  } finally {
    if (child && child.exitCode === null) child.kill()
    await Promise.all(handles.map((file) => file.close()))
  }
}

// Decode only up to the first nonsilent frame. Whisper may invent a word
// even when every sample of the recording is zero.
export async function hasAudioSignal(file) {
  const first = await run(
    [
      ...fdInput(3),
      '-map',
      '0:a:0',
      '-af',
      'silenceremove=start_periods=1:start_threshold=0',
      '-frames:a',
      '1',
      '-f',
      's16le',
      'pipe:1',
    ],
    [file],
  )
  return first.length > 0
}

export async function probe(file, decode = false) {
  const json = await run(
    [
      ...(decode ? ['-count_frames'] : []),
      '-of',
      'json',
      '-show_entries',
      'stream=codec_type,codec_name,pix_fmt,width,height,avg_frame_rate,duration,nb_frames,nb_read_frames,sample_aspect_ratio,start_time:stream_side_data=rotation',
      ...fdInput(3),
    ],
    [file],
    undefined,
    true,
  )
  return JSON.parse(json).streams
}

function compatible(s, { fps, width, height, frames }) {
  if (
    !s ||
    s.codec_name !== 'h264' ||
    s.width !== width ||
    s.height !== height ||
    s.pix_fmt !== 'yuv420p' ||
    s.side_data_list?.some((d) => d.rotation) ||
    (s.sample_aspect_ratio && s.sample_aspect_ratio !== '1:1')
  )
    return false
  const [num, den] = s.avg_frame_rate.split('/').map(Number)
  return (
    Math.abs(num / den - fps) < 0.001 &&
    Math.abs(Number(s.start_time ?? 0)) < 0.001 &&
    Number(s.nb_frames) === frames &&
    Math.abs(Number(s.duration) - frames / fps) < 0.001
  )
}

async function digest(file, spec) {
  const hash = createHash('sha256').update(JSON.stringify(['media-2', nativeVideo.test(file), spec]))
  const handle = await localFile(file)
  try {
    for await (const bytes of handle.createReadStream({ autoClose: false })) hash.update(bytes)
  } finally {
    await handle.close()
  }
  return hash.digest('hex')
}

async function* concatenate(files) {
  // Every segment is an independently decodable Annex B stream from the same encoder.
  // No B-frames: decoding order is presentation order, even at fractional frame rates.
  for (const file of files) {
    const handle = await localFile(file)
    try {
      yield* handle.createReadStream({ autoClose: false })
    } finally {
      await handle.close()
    }
  }
}

async function browserPage(browser, origin, base, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
    acceptDownloads: false,
  })
  const shell = origin + '/__render__'
  await page.context().route('**/*', (route) => {
    const url = route.request().url()
    if (url === shell)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
    if (
      (url === origin + '/stage' || url.startsWith(origin + base)) &&
      ['GET', 'HEAD'].includes(route.request().method())
    )
      return route.continue()
    return route.abort()
  })
  await page.context().routeWebSocket('**/*', (socket) => socket.close())
  await page.goto(shell)
  return page
}

async function* capture(page, options, update) {
  const { frames, src } = options
  await page.evaluate(({ width, height, src, start, frames, fps, kind, first = 0 }) => {
    document.body.style.cssText = 'margin:0;overflow:hidden;background:#050507'
    const stage = document.createElement('iframe')
    stage.sandbox = 'allow-scripts'
    stage.width = width
    stage.height = height
    stage.style.cssText = 'display:block;border:0'
    document.body.replaceChildren(stage)
    window.draw = (frame) =>
      new Promise((resolve, reject) => {
        const tick = {
          frame,
          time: frame / fps,
          globalTime: (frame + start) / fps,
          width,
          height,
          fps,
          duration: frames / fps,
          playing: false,
          rate: 1,
        }
        function finish(problem) {
          clearTimeout(timer)
          window.removeEventListener('message', receive)
          if (problem) reject(Error(problem))
          else resolve()
        }
        const timer = setTimeout(() => finish('A cena não respondeu ao pedido de quadro.'), 30000)
        function receive(event) {
          if (event.source !== stage.contentWindow || event.origin !== 'null') return
          const d = event.data
          if (d?.studio === 'boot')
            stage.contentWindow.postMessage({ studio: 'init', src, width, height, kind, tick }, '*')
          if (d?.studio === 'error') finish(String(d.message || 'Falha na cena.').slice(0, 300))
          if (d?.studio === 'drawn' && d.frame === frame) finish()
        }
        window.addEventListener('message', receive)
        if (frame === first) stage.src = '/stage'
        else stage.contentWindow.postMessage({ studio: 'draw', tick }, '*')
      })
  }, options)

  for (let n = options.first ?? 0; n < (photo.test(src) ? 1 : frames); n++) {
    await page.evaluate((i) => window.draw(i), n)
    if (options.kind === 'html') {
      await page
        .frames()[1]
        .waitForFunction(() => [...document.querySelectorAll('video')].every((v) => !v.seeking))
    }
    // A new scene lives in its own process. Its first picture reaches the page a moment after the
    // drawing is done, and a photo taken before that is black.
    if (n === (options.first ?? 0)) {
      const shown = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      await page.frames()[1].evaluate(shown)
      await page.evaluate(shown)
    }
    if (options.first != null) {
      yield await page.screenshot({ type: 'jpeg', quality: 85 })
      return
    }
    yield await page.screenshot({ type: 'png' })
    if (n % 5 === 0) update(n + 1)
  }
}

// A layered HTML scene cannot be read back from a single canvas. Use the
// isolated export viewer to reconstruct just that frame when saving a note.
export async function reviewStill(origin, id, note, format, seconds) {
  if (!/\.(?:html?|m?js|svg)$/i.test(note.src)) return
  const url = origin + '/api/preview/' + id + '/manifest'
  const data = await (await fetch(url)).json()
  const { fps, scenes, assetBase } = data
  if (data.revision !== note.revision || note.fps !== fps) return
  const i = scenes.findLastIndex((s) => Math.round(s.start * fps) <= note.frame)
  if (i < 0 || scenes[i].src !== note.src) return
  const start = Math.round(scenes[i].start * fps)
  const end = scenes[i + 1] ? Math.round(scenes[i + 1].start * fps) : Math.ceil(seconds * fps - 1e-6)
  if (end <= note.frame) return
  const width = format === '16:9' ? 1920 : 1080,
    height = format === '9:16' ? 1920 : 1080
  const src = origin + assetBase + note.src.split('/').map(encodeURIComponent).join('/')
  const kind = /\.html?$/i.test(src) ? 'html' : /\.m?js$/i.test(src) ? 'module' : 'image'
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  try {
    const page = await browserPage(browser, origin, assetBase, width, height)
    const first = note.frame - start
    const shot = await capture(
      page,
      { width, height, src, kind, fps, start, frames: end - start, first },
      () => {},
    ).next()
    if (
      shot.value &&
      shot.value.length < 4 * 1024 * 1024 &&
      (await (await fetch(url)).json()).revision === note.revision
    )
      return shot.value
  } finally {
    await browser.close()
  }
}

async function encodeVideo(path, dest, { width, height, fps, frames }) {
  const filter = [
    'setpts=PTS-STARTPTS',
    'fps=' + fps + ':round=up',
    'scale=' +
      width +
      ':' +
      height +
      ':force_original_aspect_ratio=decrease:force_divisible_by=2:reset_sar=1:flags=lanczos:out_color_matrix=bt709:out_range=tv',
    'pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2:color=0x050507',
    'tpad=stop_mode=clone:stop=-1',
  ].join(',')
  await run(
    [...fdInput(3), '-map', '0:v:0', '-vf', filter, '-frames:v', String(frames), ...encode, dest],
    [path],
  )
}

async function encodeStage(browser, origin, base, clip, dest, spec, update) {
  const { width, height, fps, frames } = spec
  const page = await browserPage(browser, origin, base, width, height)
  const src = origin + base + clip.src.split('/').map(encodeURIComponent).join('/')
  const kind = /\.html?$/i.test(src) ? 'html' : /\.m?js$/i.test(src) ? 'module' : 'image'
  const still = photo.test(src)
  try {
    const filter =
      'scale=out_color_matrix=bt709:out_range=tv' +
      (still ? ',tpad=stop_mode=clone:stop=' + (frames - 1) : '')
    await run(
      [
        ...pipeInput,
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        '-framerate',
        String(fps),
        '-i',
        'pipe:0',
        '-vf',
        filter,
        ...encode,
        dest,
      ],
      [],
      capture(page, { ...spec, start: clip.start, src, kind }, update),
    )
  } finally {
    await page.close()
  }
}

// Place music and effects under the voice at the sample. The director hears the same levels in the
// preview. The limiter only acts when the sum would clip.
async function mixing(tracks, first, voice, seconds) {
  const chains = voice
    ? ['[1:a:0]atrim=duration=' + seconds + ',asetpts=PTS-STARTPTS,aresample=48000[voice]']
    : []
  const labels = voice ? ['[voice]'] : []
  for (const [i, track] of tracks.entries()) {
    const stream = (await probe(track.path)).find((s) => s.codec_type === 'audio')
    if (!stream) throw Error('A faixa “' + track.title + '” não tem áudio.')
    const natural = Number(stream.duration) || Infinity
    const length = Math.min(track.duration ?? Infinity, natural, seconds - track.start)
    if (!(length > 0)) continue
    const steps = [
      'atrim=duration=' + length,
      'asetpts=PTS-STARTPTS',
      'aresample=48000',
      'aformat=channel_layouts=stereo',
      'volume=' + track.volume,
    ]
    if (track.fadeIn) steps.push('afade=t=in:d=' + Math.min(track.fadeIn, length))
    if (track.fadeOut) {
      const fade = Math.min(track.fadeOut, length)
      steps.push('afade=t=out:st=' + (length - fade) + ':d=' + fade)
    }
    steps.push('adelay=' + Math.round(track.start * 48000) + 'S:all=1')
    chains.push('[' + (first + i) + ':a:0]' + steps.join(',') + '[t' + i + ']')
    labels.push('[t' + i + ']')
  }
  if (!labels.length) return ''
  chains.push(
    labels.join('') +
      'amix=inputs=' +
      labels.length +
      ':duration=longest:normalize=0,alimiter=limit=0.97:level=false:latency=1,apad,atrim=duration=' +
      seconds +
      '[mix]',
  )
  return chains.join(';')
}

async function mux(segments, source, audio, tracks, output, fps, seconds) {
  const files = source ? [source] : []
  const args = source ? fdInput(3) : [...pipeInput, '-f', 'h264', '-r', String(fps), '-i', 'pipe:0']
  if (audio) {
    args.push(...fdInput(3 + files.length))
    files.push(audio)
  }
  const first = audio ? 2 : 1
  for (const track of tracks) {
    args.push(...fdInput(3 + files.length))
    files.push(track.path)
  }
  const mix = tracks.length ? await mixing(tracks, first, !!audio, seconds) : ''
  if (mix) args.push('-filter_complex', mix)
  args.push('-map', '0:v:0', '-c:v', 'copy')
  if (mix) args.push('-map', '[mix]', '-ac', '2', '-c:a', 'aac', '-b:a', '256k')
  else if (audio)
    args.push(
      '-map',
      '1:a:0',
      '-af',
      'atrim=duration=' + seconds + ',asetpts=PTS-STARTPTS',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
    )
  else args.push('-an')
  await run(
    [...args, '-movflags', '+faststart', output],
    files,
    source ? undefined : concatenate(segments),
  )
}

export async function renderMovie({
  manifest,
  root,
  origin,
  output,
  cache,
  format,
  seconds,
  progress = () => {},
}) {
  const { fps, scenes, narration, assetBase } = manifest
  const embedded = !narration && scenes.length === 1 && manifest.embeddedAudio === scenes[0].src
  const audio = narration || (embedded ? manifest.embeddedAudio : null)
  const width = format === '16:9' ? 1920 : 1080
  const height = format === '9:16' ? 1920 : 1080
  if (
    !scenes.length ||
    scenes[0].start !== 0 ||
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > 86400 ||
    !['9:16', '16:9', '1:1'].includes(format) ||
    !Number.isFinite(fps) ||
    fps < 1 ||
    fps > 240
  )
    throw Error('Confira a duração e as cenas da prévia.')
  const frames = Math.max(1, Math.ceil(seconds * fps - 1e-6))
  const spec = { width, height, fps, frames }
  const clips = scenes
    .map(({ src, start }, i) => ({
      src,
      start: Math.round(start * fps),
      end: Math.min(frames, scenes[i + 1] ? Math.round(scenes[i + 1].start * fps) : frames),
    }))
    .filter((c) => c.start < c.end)
  if (!clips.length) throw Error('Prévia sem quadros para exportar.')
  const tracks = (manifest.tracks ?? [])
    .filter((track) => track.start < seconds && track.volume > 0)
    .map((track) => ({ ...track, path: file(track.src) }))
  function file(src) {
    const path = resolve(root, src)
    if (!path.startsWith(resolve(root) + sep)) throw Error('Arquivo fora da prévia.')
    return path
  }
  const segments = []
  const transient = []
  let browser,
    mode = 'render',
    reused = 0
  try {
    progress(0, 'Conferindo a prévia')
    const source = file(clips[0].src)
    if (clips.length === 1 && /\.mp4$/i.test(source)) {
      const streams = await probe(source)
      const visual = streams.filter((s) => s.codec_type === 'video')
      const [track] = visual
      const native = { ...spec, width: track?.width, height: track?.height }
      if (
        visual.length === 1 &&
        native.width >= width &&
        native.width * height === native.height * width &&
        compatible(track, native)
      ) {
        Object.assign(spec, native)
        const withMix =
          embedded &&
          streams.length === 2 &&
          streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac')
        mode = !tracks.length && ((streams.length === 1 && !audio) || withMix) ? 'copy' : 'remux'
      }
    }
    if (mode === 'copy') {
      progress(0.45, 'Preservando o MP4 original')
      await copyFile(source, output, constants.COPYFILE_EXCL)
    } else {
      if (mode === 'render') {
        for (const [i, clip] of clips.entries()) {
          const length = clip.end - clip.start
          const update = (n) =>
            progress((0.88 * (clip.start + n)) / frames, 'Cena ' + (i + 1) + ' de ' + clips.length)
          update(0)
          const path = file(clip.src)
          // The dependencies of arbitrary scene code cannot be inferred from the entry file.
          const dimensions = { ...spec, frames: length }
          const key = (nativeVideo.test(path) || photo.test(path)) && (await digest(path, dimensions))
          const dest = key && join(cache, key + '.h264')
          if (dest) {
            const existing = await lstat(dest).catch((err) => {
              if (err.code !== 'ENOENT') throw err
            })
            if (existing?.isFile() && existing.nlink === 1 && existing.size > 0) {
              segments.push(dest)
              reused++
              update(length)
              continue
            }
          }
          const tmp = join(cache, '.' + randomUUID() + '.h264')
          transient.push(tmp)
          if (nativeVideo.test(path)) await encodeVideo(path, tmp, dimensions)
          else {
            if (
              !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin) ||
              !/^\/api\/preview\/[\w/-]+\/files\/~[\da-f]{32}\/$/.test(assetBase)
            )
              throw Error('Endereço da prévia inválido.')
            const { chromium } = await import('playwright-core')
            browser ??= await chromium.launch({
              channel: 'chrome',
              headless: true,
              args: ['--mute-audio'],
            })
            await encodeStage(browser, origin, assetBase, clip, tmp, dimensions, update)
          }
          if (dest) await rename(tmp, dest)
          segments.push(dest || tmp)
          update(length)
        }
      }
      progress(0.9, audio || tracks.length ? 'Sincronizando o áudio' : 'Montando o MP4')
      await mux(
        segments,
        mode === 'remux' ? source : null,
        audio ? file(audio) : null,
        tracks,
        output,
        fps,
        seconds,
      )
    }
    progress(0.95, 'Conferindo o vídeo final')
    const streams = await probe(output, true)
    const v = streams.find((s) => s.codec_type === 'video')
    if (
      !compatible(v, spec) ||
      Number(v.nb_read_frames) !== frames ||
      streams.filter((s) => s.codec_type === 'audio').length !== (audio || tracks.length ? 1 : 0)
    )
      throw Error('O arquivo exportado não corresponde à duração, às dimensões ou às faixas da prévia.')
    progress(1, 'Exportação concluída')
    return { ...spec, mode, reused }
  } finally {
    await browser?.close()
    await Promise.all(transient.map((path) => rm(path, { force: true })))
  }
}
