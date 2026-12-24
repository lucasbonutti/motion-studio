import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { studio } from '../server/start.mjs'

const root = await mkdtemp(join(tmpdir(), 'motion-direction-'))
const channelsPath = join(root, 'channels')
const app = studio({ channelsPath, cachePath: join(root, 'cache'), refsPath: join(root, 'references') })
let browser
try {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1480, height: 960 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === base || ['blob:', 'data:'].includes(url.protocol)) return route.continue()
    errors.push('Requisição externa: ' + url.origin)
    return route.abort()
  })
  // Keep production files and the user's pasteboard untouched.
  await page.addInitScript(() => {
    if (window !== window.top) return
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
    window.addEventListener('message', (e) => {
      if (e.data?.studio === 'captured') window.photoFrame = e.data.frame
    })
  })

  async function create(path, data) {
    const r = await page.request.post(base + '/api/channels' + path, { headers: { origin: base }, data })
    assert.equal(r.status(), 201, await r.text())
    return r.json()
  }
  const channel = await create('', { name: 'Direção' })
  const video = await create('/' + channel.id + '/videos', { title: 'Três cenas', duration: 6 })
  const id = channel.id + '/' + video.id
  const folder = join(channelsPath, video.path)
  const source = join(folder, 'preview')
  const index = join(folder, 'review', 'notes.json')
  const notes = async () => JSON.parse(await readFile(index, 'utf8')).notes
  const scene = (red) =>
    writeFile(
      join(source, 'cor.js'),
      `
    export default function draw({frame,ctx,width,height}){
      ctx.fillStyle='rgb(${red},'+(frame*5)+',18)'
      ctx.fillRect(0,0,width,height)
    }
    export function hitTest({x,y,width,height}){
      if(x>width/4 && x<width*.75 && y>height/4 && y<height*.75)
        return {x:width/4,y:height/4,width:width/2,height:height/2,label:'Região central',selector:'draw.centro'}
    }`,
    )
  await scene(50)
  await writeFile(
    join(source, 'sol.html'),
    `<!doctype html>
    <svg viewBox="0 0 1080 1920" width="1080" height="1920">
      <circle id="sol" data-motion-label="Sol dourado" cx="540" cy="960" r="270" fill="gold"/>
    </svg>`,
  )
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=108x192:r=30:d=2',
    '-an',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    join(source, 'clip.mp4'),
  ])
  await writeFile(
    join(source, 'manifest.json'),
    JSON.stringify({
      fps: 30,
      scenes: [
        { title: 'Cor', start: 0, src: 'cor.js' },
        { title: 'Luz', start: 2, src: 'sol.html' },
        { title: 'Clipe', start: 4, src: 'clip.mp4' },
      ],
    }),
  )

  const button = (name) => page.getByRole('button', { name, exact: true })
  const at = (frame) => page.locator('.review-editor[data-frame="' + frame + '"]').waitFor()
  const moveTo = async (index) => {
    await page.locator('.scene[data-scene-index="' + index + '"]').click()
    await at(index * 60)
  }
  const canvas = page.frameLocator('.preview-plane iframe.active').locator('canvas')
  const layer = page.locator('.annotation-layer')
  const shot = (frame) => page.waitForFunction((n) => window.photoFrame === n, frame)
  async function draw(tool) {
    await button(tool).click()
    const rect = await layer.boundingBox()
    assert.ok(rect)
    const { x, y, width: w, height: h } = rect
    await page.mouse.move(x + w * 0.25, y + h * 0.3)
    await page.mouse.down()
    await page.mouse.move(x + w * 0.65, y + h * 0.62, { steps: 12 })
    await page.mouse.up()
  }
  async function save(text) {
    await page.getByLabel('Comentário de direção', { exact: true }).fill(text)
    const posted = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url() === base + '/api/review/' + id,
    )
    await button('Salvar').click()
    const response = await posted
    assert.ok(response.ok(), await response.text())
    await page.locator('.notes-panel').getByText(text, { exact: true }).waitFor()
    await page.locator('.note-composer').waitFor({ state: 'detached' })
  }
  async function pixel(target) {
    await target.waitFor()
    return target.evaluate((el) => Array.from(el.getContext('2d').getImageData(8, 8, 1, 1).data))
  }
  await page.goto(base + '/#/editor/' + id)
  await canvas.waitFor()
  await page.keyboard.press('Shift+ArrowRight')
  await at(10)
  await layer.click()
  await page.locator('.note-hint').getByText('Região central').waitFor()
  await page.locator('.mark-graphic[data-kind="element"] rect').first().waitFor()
  await draw('Circular')
  await shot(10)
  await save('Abrir mais o círculo')
  const [first] = await notes()
  assert.equal(first.frame, 10)
  assert.equal(first.mark.kind, 'circle')
  assert.equal(first.src, 'cor.js')
  first.mark.points.flat().forEach((v, i) => assert(Math.abs(v - [0.25, 0.3, 0.65, 0.62][i]) < 0.01))
  const jpeg = await readFile(join(folder, 'review', first.image))
  assert.equal(jpeg.readUIntBE(0, 3), 0xffd8ff)
  await button('Ver quadro anotado').click()
  await page.locator('.note-photo .mark-graphic[data-kind="circle"]').waitFor()
  const color = await page.getByAltText('Quadro original').evaluate(async (img) => {
    await img.decode()
    const context = document.createElement('canvas').getContext('2d')
    context.drawImage(img, 0, 0)
    return [img.naturalWidth, img.naturalHeight, ...context.getImageData(8, 8, 1, 1).data]
  })
  assert.deepEqual(color.slice(0, 2), [486, 864])
  assert.ok(Math.abs(color[2] - 50) < 5 && Math.abs(color[3] - 50) < 5, 'JPEG do quadro 10')
  await button('Fechar').click()
  await page.keyboard.press('Shift+ArrowRight')
  await at(20)
  await draw('Desenho livre')
  await shot(20)
  await save('Suavizar este caminho')
  const pen = (await notes()).find((n) => n.frame === 20)
  assert.equal(pen.mark.kind, 'pen')
  assert.ok(pen.mark.points.length > 3)
  console.log('Inspeção opcional de Canvas, círculo, traçado e registro de quadro verificados.')

  await moveTo(1)
  await page.frameLocator('.preview-plane iframe.active').locator('#sol').waitFor()
  await button('Selecionar elemento').click()
  await layer.click()
  await page.locator('.note-hint').getByText('Sol dourado').waitFor()
  await save('Reduzir o brilho')
  const sun = (await notes()).find((n) => n.frame === 60)
  assert.equal(sun.mark.kind, 'element')
  assert.equal(sun.mark.selector, '#sol')
  assert.ok(sun.image, 'Captura da composição SVG')
  assert.deepEqual(sun.mark.points, [
    [0.25, 0.359375],
    [0.75, 0.640625],
  ])

  await moveTo(2)
  await page.frameLocator('.preview-plane iframe.active').locator('video').waitFor()
  await button('Selecionar elemento').click()
  await layer.click()
  await page.locator('.note-hint').getByText('Ponto no vídeo').waitFor()
  await shot(0)
  await save('Antecipar o corte')
  const mp4 = (await notes()).find((n) => n.frame === 120)
  assert.equal(mp4.mark.kind, 'pin')
  assert.ok(mp4.image)
  console.log('Seleção SVG com seletor estável e marcação de MP4 sem exigir camadas verificadas.')

  // Reload verifies disk persistence independently of React state. Return to the first note.
  await page.reload()
  const ticks = page.locator('.note-tick')
  await ticks.nth(3).waitFor()
  await ticks.first().click()
  await at(10)
  await layer.locator('[data-kind="circle"]').waitFor()
  await page.getByRole('button', { name: /Copiar correções/ }).click()
  await page.waitForFunction(() => !!window.copied)
  const brief = await page.evaluate(() => window.copied)
  assert.ok(
    brief.includes(folder) && brief.includes('review/notes.json') && brief.includes('CLAUDE.md da raiz'),
  )
  assert.ok(brief.includes('Abrir mais o círculo'))
  assert.ok(brief.includes('#sol'))
  assert.ok(brief.includes('00:00:10'))
  for (const note of [first, pen, sun, mp4]) {
    const annotated = note.id + '-marked.jpg'
    assert.ok(brief.includes('review/' + annotated))
    const image = await readFile(join(folder, 'review', annotated))
    assert.equal(image.readUIntBE(0, 3), 0xffd8ff)
  }
  const circleRGB = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      join(folder, 'review', first.id + '-marked.jpg'),
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { maxBuffer: 2 * 1024 * 1024 },
  )
  const [[x0, y0], [x1]] = first.mark.points
  const pixelIndex = (Math.round(y0 * 864) * 486 + Math.round((x0 + x1) * 243)) * 3
  assert(
    circleRGB[pixelIndex] > 165 && circleRGB[pixelIndex + 1] > 75,
    'O círculo deve aparecer no JPEG entregue ao agente',
  )

  await scene(202)
  const current = page.locator('.pane[data-current]').frameLocator('iframe.active').locator('canvas')
  await page.getByText('Prévia atualizada').first().waitFor()
  await current.waitFor()
  await page.getByRole('tab', { name: 'Versões' }).click()
  await button('Comparar').click()
  const old = page.locator('.pane.before').frameLocator('iframe.active').locator('canvas')
  await at(10)
  assert.deepEqual(await pixel(old), [50, 50, 18, 255])
  assert.deepEqual(await pixel(current), [202, 50, 18, 255])
  assert.deepEqual(await readFile(join(folder, 'review', first.image)), jpeg)
  await button('Cortina').click()
  await page.getByLabel('Posição da cortina').fill('30')
  assert.match(await page.locator('.pane.before').getAttribute('style'), /inset\(0px 70% 0px 0px\)/)
  const zoom = page.getByLabel('Ampliar imagem')
  const width = (await page.locator('.pane.before .preview-plane').boundingBox()).width
  await zoom.selectOption('2')
  await page.waitForFunction((initial) => {
    const sizes = [...document.querySelectorAll('.pane .preview-plane')].map(
      (el) => el.getBoundingClientRect().width,
    )
    return sizes.length === 2 && sizes[0] > initial && sizes[0] === sizes[1]
  }, width)
  await zoom.selectOption('1')
  await page.keyboard.press('Escape')
  await page.locator('.pane.before').waitFor({ state: 'detached' })
  // Selecting is enough to tell the agent which element is meant.
  await moveTo(1)
  await button('Selecionar elemento').click()
  await layer.click()
  const pointer = join(folder, 'review', 'current.json')
  let now
  for (let i = 0; i < 40 && now?.selected?.selector !== '#sol'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    now = JSON.parse(await readFile(pointer, 'utf8').catch(() => 'null'))
  }
  assert.equal(now.selected.selector, '#sol')
  assert.equal(now.seconds, 2)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Camadas' }).click()
  await page.locator('.layer-row', { hasText: 'Sol dourado' }).click()
  await page.locator('.note-hint').getByText('Sol dourado').waitFor()
  const text = 'Comentário na versão com o sol original'
  const field = page.getByLabel('Comentário de direção', { exact: true })
  await field.fill(text)
  await scene(210)
  await page.getByText('A prévia mudou. Esta nota pertence à versão anterior.').waitFor()
  await layer.click({ position: { x: 5, y: 5 } })
  assert.equal(await field.inputValue(), text)
  await button('Salvar').click()
  await page.locator('.note-composer').waitFor({ state: 'detached' })
  const saved = (await notes()).find((note) => note.text === text)
  assert.equal(saved.mark.selector, '#sol')
  assert.equal(
    await layer.locator('.mark-graphic[data-kind="element"]:not([data-hover="true"])').count(),
    0,
  )
  assert.notEqual(
    saved.revision,
    (await (await fetch(base + '/api/preview/' + id + '/manifest')).json()).revision,
  )
  assert.deepEqual(errors, [])
  console.log('Volta pela timeline, pedido copiado e cópia anterior lado a lado verificados.')
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
  await rm(root, { recursive: true, force: true })
}
