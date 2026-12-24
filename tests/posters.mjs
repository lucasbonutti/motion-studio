// Regenerate stills for the bundled example only, using the exact same sandbox as the player.
import { studio } from '../server/start.mjs'
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
const app = studio()
let browser
try {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 270, height: 480 }, deviceScaleFactor: 1 })
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 250))
  })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(base + '/api/status')
  const config = JSON.parse(await readFile('demo/manifest.json', 'utf8'))
  const { assetBase } = await (await page.request.get(base + '/api/preview/demo/manifest')).json()
  await mkdir('demo/stills', { recursive: true })
  for (const [i, scene] of config.scenes.entries()) {
    await page.evaluate(
      ({ src, kind }) => {
        document.body.innerHTML = ''
        document.body.style.cssText = 'margin:0;overflow:hidden'
        const frame = document.createElement('iframe')
        frame.setAttribute('sandbox', 'allow-scripts')
        frame.width = 1080
        frame.height = 1920
        frame.style.cssText = 'display:block;border:0;transform-origin:0 0;transform:scale(.25)'
        frame.src = '/stage'
        window.feedback = null
        window.tick = (t) => ({
          frame: t * 30,
          width: 1080,
          height: 1920,
          fps: 30,
          duration: 8,
          time: t,
          playing: false,
          rate: 1,
        })
        window.onmessage = (e) => {
          if (e.source !== frame.contentWindow) return
          if (e.data.studio === 'boot')
            frame.contentWindow.postMessage(
              { studio: 'init', width: 1080, height: 1920, src, kind, tick: window.tick(0) },
              '*',
            )
          else window.feedback = e.data
        }
        document.body.append(frame)
      },
      { src: base + assetBase + scene.src, kind: scene.src.endsWith('.html') ? 'html' : 'module' },
    )
    scene.frames = []
    for (const [j, t] of [0, 1.5, 3, 4.5, 6, 7.5].entries()) {
      if (j)
        await page.evaluate((t) => {
          window.feedback = null
          document
            .querySelector('iframe')
            .contentWindow.postMessage({ studio: 'draw', tick: window.tick(t) }, '*')
        }, t)
      await page.waitForFunction(() => !!window.feedback, null, { timeout: 8000 })
      const state = await page.evaluate(() => window.feedback)
      if (state.studio === 'error') throw Error(state.message)
      const path = 'stills/' + i + '-' + j + '.jpg'
      await page.screenshot({ path: 'demo/' + path, quality: 91 })
      scene.frames.push(path)
    }
    scene.poster = scene.frames[0]
    console.log('Miniaturas de ' + scene.title)
  }
  await writeFile('demo/manifest.json', JSON.stringify(config, null, 2) + '\n')
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
}
