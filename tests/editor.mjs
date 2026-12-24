import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { studio } from '../server/start.mjs'

const root = await mkdtemp(join(tmpdir(), 'motion-editor-'))
const channelsPath = join(root, 'channels')
const server = studio({
  channelsPath,
  cachePath: join(root, 'cache'),
  refsPath: join(root, 'references'),
})
let browser
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  async function shot(name) {
    if (process.env.STUDIO_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, name + '.png') })
  }
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + res.url())
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === base || ['blob:', 'data:'].includes(url.protocol)) return route.continue()
    errors.push('Requisição externa: ' + url.origin)
    return route.abort()
  })

  const editor = page.locator('.review-editor')
  const at = (frame) => page.locator('.review-editor[data-frame="' + frame + '"]').waitFor()
  const playing = (flag) => page.locator('.review-editor[data-playing="' + flag + '"]').waitFor()
  const key = (code) => page.keyboard.press(code)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const stage = page.frameLocator('.preview-plane iframe.active')
  const resetFocus = () => page.evaluate(() => document.activeElement?.blur())

  await page.goto(base + '/#/editor')
  await editor.waitFor()
  await stage.locator('canvas').first().waitFor()
  await playing(false)
  await page.evaluate(() => document.fonts.ready)
  await shot('editor')
  await key('Home')
  await at(0)
  await key('ArrowRight')
  await at(1)
  await key('ArrowLeft')
  await at(0)
  await key('Shift+ArrowRight')
  await at(10)
  await key('End')
  await at(719)
  await key('Home')
  await at(0)
  console.log('Busca por quadro, limites e atalhos OK.')

  const speed = page.getByLabel('Velocidade', { exact: true })
  const faster = await speed
    .locator('option')
    .evaluateAll((opts) => opts.find((opt) => parseFloat(opt.value) > 1)?.value)
  assert.ok(faster, 'O seletor deve oferecer uma velocidade acima de 1×.')
  await speed.selectOption(faster)
  assert.equal(await speed.inputValue(), faster)
  await button('Reproduzir').click()
  await playing(true)
  await page.waitForFunction(() => Number(document.querySelector('.review-editor').dataset.frame) > 2)
  await button('Pausar').click()
  await playing(false)
  await speed.selectOption('1')
  await resetFocus()
  await key('Home')
  await at(0)
  await key('Space')
  await playing(true)
  await key('Space')
  await playing(false)

  for (const index of [1, 2, 0]) {
    const scene = page.locator('button[data-scene-index="' + index + '"]').first()
    await scene.click()
    await at(index * 240)
    await page
      .locator('button[data-scene-index="' + index + '"][data-active="true"]')
      .first()
      .waitFor()
    await stage
      .locator(index === 1 ? 'svg' : 'canvas')
      .first()
      .waitFor()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('editor-mobile')
  await page.setViewportSize({ width: 1280, height: 800 })
  await shot('editor-mac')
  const slider = page.getByRole('slider', { name: 'Posição na timeline' })
  await slider.click()
  await page.waitForFunction(() => Number(document.querySelector('.review-editor').dataset.frame) > 0)
  console.log('Player, velocidade, timeline e transição entre SVG e Canvas OK.')

  // Mark a short section and observe the playhead wrapping without a timer-based sleep.
  await resetFocus()
  await key('Home')
  await at(0)
  await key('l')
  await key('Shift+ArrowRight')
  await at(10)
  await key('i')
  for (const frame of [20, 30, 40]) {
    await key('Shift+ArrowRight')
    await at(frame)
  }
  await key('o')
  await key('Shift+ArrowLeft')
  await at(30)
  await key('Space')
  await playing(true)
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.review-editor')
      const n = Number(el.dataset.frame)
      return el.dataset.playing === 'true' && n >= 10 && n < 30
    },
    null,
    { timeout: 4500 },
  )
  await key('Space')
  await playing(false)
  assert(Number(await editor.getAttribute('data-frame')) <= 40)
  console.log('Repetição entre I e O OK.')

  async function create(path, data) {
    const response = await page.request.post(base + '/api/channels' + path, {
      headers: { origin: base },
      data,
    })
    assert.equal(response.status(), 201, await response.text())
    return response.json()
  }
  const c = await create('', { name: 'Canal de teste' })
  const v = await create('/' + c.id + '/videos', { title: 'Prévia de teste', duration: 70 })
  const preview = join(channelsPath, v.path, 'preview')
  await mkdir(preview, { recursive: true })
  // Encode the current frame in the green channel, and the source revision in red.
  const render = (red) =>
    writeFile(
      join(preview, 'scene.js'),
      'export default function render({ctx, frame}){ctx.fillStyle="rgb(' +
        red +
        ',"+frame+",0)";ctx.fillRect(0,0,64,64)}',
    )
  await render(25)
  await page.goto(base + '/#/editor/' + c.id + '/' + v.id)
  const canvas = stage.locator('canvas').first()
  async function checkPixel(red, frame) {
    const end = Date.now() + 12000
    let current
    while (Date.now() < end) {
      try {
        current = await canvas.evaluate(
          async (node) => {
            await new Promise((resolve) => requestAnimationFrame(() => resolve()))
            return Array.from(node.getContext('2d').getImageData(1, 1, 1, 1).data)
          },
          undefined,
          { timeout: 2000 },
        )
      } catch (e) {
        if (!/detached|destroyed|Timeout/.test(e.message)) throw e
        continue
      }
      if (current[0] === red && current[1] === frame && current[3] === 255) return
    }
    assert.deepEqual(current, [red, frame, 0, 255], 'O quadro não acompanhou a revisão do código')
  }
  await checkPixel(25, 0)
  await page.locator('.scene-thumb img').waitFor()
  await shot('editor-projeto')
  await resetFocus()
  await key('Shift+ArrowRight')
  await at(10)
  await checkPixel(25, 10)
  await render(215)
  await checkPixel(215, 10)
  await at(10)
  await playing(false)
  console.log('Troca de código na prévia local preservou o quadro e a pausa.')
  await writeFile(
    join(preview, 'scene.js'),
    "export default function render(){throw Error('Erro proposital de revisão')}",
  )
  await page.getByText('Erro proposital de revisão', { exact: true }).waitFor()
  await checkPixel(215, 10)
  await render(120)
  await checkPixel(120, 10)
  await page.locator('.scene-error').waitFor({ state: 'detached' })
  console.log('A recuperação manteve o quadro anterior até o próximo código válido.')

  // Simulated clock and decoded peak measurements. No real recording or generated audio.
  await page.evaluate(() => {
    window.Audio = class {
      readyState = 4
      duration = 3.2
      currentTime = 0
      ended = false
      set src(path) {
        if (path) {
          window.testClock = this
          queueMicrotask(() => this.onloadedmetadata())
        }
      }
      play() {
        return Promise.resolve()
      }
      pause() {}
      removeAttribute() {}
      load() {}
    }
    window.OfflineAudioContext = class {
      async decodeAudioData() {
        return {
          duration: 3.2,
          length: 800,
          numberOfChannels: 1,
          getChannelData: () => new Float32Array(800),
        }
      }
    }
  })
  await writeFile(join(preview, 'narration.wav'), 'stub')
  await page.locator('.recorded canvas').waitFor()
  await page.waitForFunction(
    () => document.querySelector('.track-content').getAttribute('aria-valuemax') === '95',
  )
  await checkPixel(120, 10)
  await button('Reproduzir').click()
  await page.evaluate(() => {
    window.testClock.currentTime = 2.1
  })
  await at(63)
  await render(55)
  await checkPixel(55, 63)
  await playing(true)
  await button('Pausar').click()
  await key('ArrowRight')
  await at(64)
  assert.equal(await page.evaluate(() => window.testClock.currentTime), 64 / 30)
  console.log('Duração, velocidade do relógio e sincronização de voz simuladas OK.')
  // Hold decoding until after play. The first effect lasts less than one frame.
  await page.evaluate(() => {
    const Offline = window.OfflineAudioContext
    window.OfflineAudioContext = class extends Offline {
      constructor(channels) {
        super()
        this.effect = channels === 2
      }
      async decodeAudioData() {
        if (!this.effect) return super.decodeAudioData()
        await new Promise((resolve) => {
          window.finishDecoding = resolve
        })
        return new AudioBuffer({ length: 960, sampleRate: 48000 })
      }
    }
    const Audio = window.Audio
    window.Audio = class extends Audio {
      set src(path) {
        if (!path.includes('fundo.wav')) {
          super.src = path
          return
        }
        this.duration = 60
        window.music = this
        queueMicrotask(() => this.onloadedmetadata())
      }
    }
    // Use a real, silent Web Audio graph and inspect the ramps scheduled on its clock.
    const Context = window.AudioContext
    window.AudioContext = class extends Context {
      createBufferSource() {
        const node = super.createBufferSource()
        const start = node.start.bind(node)
        node.start = (...args) => {
          window.effectStart = args
          start(...args)
        }
        return node
      }
    }
    window.fades = []
    const ramp = AudioParam.prototype.linearRampToValueAtTime
    AudioParam.prototype.linearRampToValueAtTime = function (value, time) {
      window.fades.push([value, time])
      return ramp.call(this, value, time)
    }
  })
  await writeFile(join(preview, 'fundo.wav'), 'stub')
  await writeFile(join(preview, 'curto.wav'), 'stub')
  const config = join(preview, 'manifest.json')
  await writeFile(
    config,
    JSON.stringify({
      audio: [
        { kind: 'music', src: 'fundo.wav', fadeOut: 2, volume: 0.8 },
        { kind: 'effect', src: 'curto.wav', start: 2.4, fadeIn: 0.005, fadeOut: 0.01 },
      ],
    }),
  )
  await page.waitForFunction(() => !!window.finishDecoding && !!window.music)
  await button('Reproduzir').click()
  await playing(true)
  await page.evaluate(() => {
    window.testClock.currentTime = 2.2
    window.finishDecoding()
  })
  await page.waitForFunction(() => !!window.effectStart)
  const mix = await page.evaluate(() => ({
    start: window.effectStart,
    fades: window.fades,
    volume: window.music.volume,
  }))
  assert(Math.abs(mix.volume - 0.4) < 0.001, 'Fade da música termina junto com o vídeo')
  assert.deepEqual(
    mix.fades.map(([v, t]) => [v, Math.round((t - mix.start[0]) * 1000)]),
    [
      [1, 5],
      [0, 20],
    ],
  )
  await button('Pausar').click()
  await rm(config)
  console.log('Efeito curto decodificado após o play e fade da música verificados.')
  const css = join(preview, 'layout.css')
  const html = join(preview, 'index.html')
  await writeFile(
    css,
    'div {background:rgb(1, 23, 45); animation: move 2s linear both} @keyframes move { from { opacity: 0 } to { opacity: 1 } }',
  )
  await writeFile(
    html,
    '<!doctype html><html><head><link rel="stylesheet" href="layout.css"></head><body><div id="box">HTML</div></body></html>',
  )
  await stage.locator('#box').waitFor()
  await key('Home')
  await key('Shift+ArrowRight')
  await at(10)
  const box = stage.locator('#box')
  await page.waitForFunction(() => document.querySelector('.review-editor').dataset.frame === '10')
  const styles = await box.evaluate(async (e) => {
    for (let n = 0; n < 60; n++) {
      const st = getComputedStyle(e)
      if (Math.abs(Number(st.opacity) - 1 / 6) < 0.001) return st.backgroundColor
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    return 'opacity ' + getComputedStyle(e).opacity
  })
  assert.equal(styles, 'rgb(1, 23, 45)')
  await writeFile(css, 'div{background:rgb(15, 55, 15);}')
  await page.getByText('Prévia atualizada').first().waitFor()
  await page.waitForFunction(() => !!document.querySelector('.review-editor'))
  const limit = Date.now() + 6500
  let color = ''
  while (Date.now() < limit) {
    try {
      color = await box.evaluate((e) => getComputedStyle(e).backgroundColor)
    } catch {
      continue
    }
    if (color === 'rgb(15, 55, 15)') break
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
  assert.equal(color, 'rgb(15, 55, 15)')
  await at(10)
  console.log('O HTML avulso responde ao tempo e atualiza ao editar somente o CSS.')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=108x192:r=30:d=3',
    '-an',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    join(preview, 'video.mp4'),
  ])
  await writeFile(
    join(preview, 'manifest.json'),
    JSON.stringify({ scenes: [{ start: 0, src: 'video.mp4' }] }),
  )
  const media = stage.locator('video')
  await media.waitFor()
  assert.equal(await media.evaluate((el) => el.videoWidth), 108)
  await key('Shift+ArrowRight')
  await at(20)
  const landed = await media.evaluate(async (el) => {
    for (let n = 0; n < 120; n++) {
      if (!el.seeking && Math.abs(el.currentTime - 20 / 30) < 0.01) return true
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    return false
  })
  assert(landed)
  console.log('A prévia aceitou um trecho MP4 mudo e buscou a posição do quadro 20.')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
  await rm(root, { recursive: true, force: true })
}
