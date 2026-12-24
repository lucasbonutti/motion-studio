import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtemp, readFile, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { studio } from '../server/start.mjs'
const tmp = await mkdtemp(join(tmpdir(), 'ms-brief-'))
const channelsPath = join(tmp, 'channels')
const app = studio({ channelsPath, refsPath: join(tmp, 'references'), cachePath: join(tmp, 'cache') })
let browser
try {
  await once(app.listen(0, '127.0.0.1'), 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  const post = async (path, body) => {
    const res = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert(res.ok, await res.clone().text())
    return res.json()
  }
  const c = await post('channels', { name: 'Luz & Cor' })
  const v = await post('channels/' + c.id + '/videos', { title: 'Por que o céu é azul?' })
  const dir = join(channelsPath, v.path)
  const id = c.id + '/' + v.id
  const source = join(dir, 'preview', 'video.mp4')
  const create = () =>
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=navy:s=1080x1920:r=60:d=1',
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      source,
    ])
  create()
  const m = await (await fetch(base + '/api/preview/' + id + '/manifest')).json()
  assert.equal(m.fps, 60)
  assert.equal(m.nativeDuration, 1)
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1280, height: 815 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  page.setDefaultTimeout(10000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.brief = value
        },
      },
    })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.STUDIO_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, name + '.png') })
  }
  await page.goto(base + '/#/channels/' + c.id)
  await button('Copiar pedido de identidade').click()
  await page.waitForFunction(() => window.brief?.includes('create-channel/SKILL.md'))
  const setupBrief = await page.evaluate(() => window.brief)
  assert(setupBrief.includes(join(channelsPath, c.path, 'SKILL.md')))
  assert(setupBrief.includes('CLAUDE.md da raiz') && !setupBrief.includes('AGENTS.md'))
  await button('Definir identidade').click()
  await page
    .locator('textarea[aria-label="Identidade do canal"]')
    .fill('Luz quente e tipografia sem serifa.')
  await button('Salvar').click()
  await button('Ver identidade').waitFor()
  await page.goto(base + '/#/channels/' + c.id + '/videos/' + v.id)
  await page.getByRole('tab', { name: 'Roteiro' }).click()
  await page.locator('textarea[aria-label="Roteiro"]').fill('A luz do sol reúne todas as cores.')
  await page.getByRole('tab', { name: 'Prévia' }).click()
  await page.getByRole('tab', { name: 'Roteiro' }).click()
  const script = page.locator('textarea[aria-label="Roteiro"]')
  assert.equal(await script.inputValue(), 'A luz do sol reúne todas as cores.')
  await button('Salvar roteiro').click()
  await button('Salvo').waitFor()
  await script.fill('Meu rascunho')
  await writeFile(join(dir, 'script.txt'), 'O agente alterou o texto.')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByText('O arquivo mudou. Seu rascunho foi mantido.').waitFor()
  assert.equal(await script.inputValue(), 'Meu rascunho')
  assert(await button('Salvar roteiro').isDisabled())
  await button('Descartar rascunho e ler arquivo').click()
  assert.equal(await script.inputValue(), 'O agente alterou o texto.')
  await page.getByRole('tab', { name: 'Storyboard' }).click()
  await button('Copiar pedido de storyboard').click()
  await page.waitForFunction(() => window.brief?.includes('Aguarde minha aprovação'))
  const first = await page.evaluate(() => window.brief)
  assert(
    first.includes('../../SKILL.md') &&
      first.includes('CLAUDE.md da raiz') &&
      first.includes(dir) &&
      first.includes('script.txt') &&
      !first.includes('/references/'),
  )
  await copyFile('demo/stills/0-0.jpg', join(dir, 'storyboard/01.jpg'))
  await button('Atualizar storyboard').click()
  await page.locator('.ms-samples button').first().click()
  await button('Fechar').click()
  await button('Aprovar storyboard').click()
  await button('Copiar pedido de produção').click()
  await page.waitForFunction(() => window.brief.includes('amostra aprovada'))
  const production = await page.evaluate(() => window.brief)
  assert(production.includes('por código') && production.includes('storyboard/'))
  assert(production.includes('Surpreenda-me. A direção de arte é toda sua.'))
  assert(!/framework|\/docs\/|previewGuide|Motion Studio|create-channel/i.test(production))
  assert(!production.includes('/references/'))
  await shot('production')
  await copyFile('demo/stills/1-0.jpg', join(dir, 'storyboard/01.jpg'))
  await button('Atualizar storyboard').click()
  await button('Aprovar storyboard').waitFor()
  console.log('Identidade, roteiro, aprovação e atualização do storyboard conferidos.')
  await page.goto(base + '/#/editor/' + id)
  await page.getByRole('tab', { name: 'Prévia' }).click()
  await page.locator('.preview-plane iframe.active').waitFor()
  await page.keyboard.press('End')
  await page.locator('.review-editor[data-frame="59"]').waitFor()
  await button('Desenhar seta').click()
  const canvas = await page.locator('.annotation-layer').boundingBox()
  await page.mouse.move(canvas.x + canvas.width * 0.2, canvas.y + canvas.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * 0.7, canvas.y + canvas.height * 0.5, { steps: 6 })
  await page.mouse.up()
  await page.getByLabel('Comentário de direção').fill('Aproximar a câmera')
  await shot('direction')
  await button('Salvar').click()
  await button('Marcar como corrigida').click()
  await page.getByText('Para conferir', { exact: true }).waitFor()
  await button('Aprovar').click()
  await button('Aprovadas').click()
  await button('Reabrir').click()
  await button('Abertas').click()
  await button('Marcar como corrigida').waitFor()
  await page.getByRole('button', { name: /Copiar correções/ }).click()
  await page.waitForFunction(() => window.brief.includes('Aproximar a câmera'))
  const corrections = await page.evaluate(() => window.brief)
  for (const prompt of [first, production, corrections]) {
    assert(prompt.includes('CLAUDE.md da raiz') && prompt.includes('../../SKILL.md'))
    assert(!/AGENTS\.md|\/CLAUDE\.md|\/docs\//i.test(prompt))
  }
  assert(corrections.includes('SKILL.md') && corrections.includes('-marked.jpg'))
  await button('Exportar').click()
  await button('Exportar MP4').click()
  const link = page.getByRole('link', { name: 'Baixar MP4' })
  await link.waitFor()
  const file = await link.getAttribute('href')
  const downloaded = Buffer.from(await (await fetch(base + file)).arrayBuffer())
  assert.deepEqual(downloaded, await readFile(source))
  const firstHistory = await (await fetch(base + '/api/versions/' + id)).json()
  assert.equal(firstHistory.versions.length, 1)
  assert.equal(firstHistory.versions[0].movie.mode, 'copy')
  assert.equal(
    firstHistory.versions[0].movie.path,
    join(dir, 'exports', firstHistory.versions[0].id + '.mp4'),
  )
  assert.equal(firstHistory.versions[0].movie.frames, 60)
  console.log(
    'Seta, estados de revisão, leitura de FPS e download idêntico ao MP4 original verificados.',
  )
  await shot('export')
  await button('Fechar').click()
  await page.setViewportSize({ width: 900, height: 760 })
  await shot('direction-compact')
  for (const width of [900, 680, 390]) {
    await page.setViewportSize({ width, height: 790 })
    assert(
      await page.locator('.review-bar').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Overflow do cabeçalho em ' + width,
    )
  }
  await page.setViewportSize({ width: 1280, height: 815 })
  const master = join(tmp, 'com-audio.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    source,
    '-f',
    's16le',
    '-ar',
    '48000',
    '-ac',
    '1',
    '-i',
    '/dev/zero',
    '-t',
    '1',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    master,
  ])
  await copyFile(master, source)
  await page.getByText('Áudio do MP4', { exact: true }).waitFor()
  await button('Silenciar MP4').click()
  await button('Exportar').click()
  await page.getByText(/Áudio original do MP4/).waitFor()
  await button('Exportar MP4').click()
  await link.waitFor()
  const withSound = await fetch(base + (await link.getAttribute('href')))
  assert.deepEqual(Buffer.from(await withSound.arrayBuffer()), await readFile(master))
  console.log('MP4 com AAC preservado, inclusive com o monitor silenciado.')
  await button('Fechar').click()
  // A legacy export can have the same file revision but no separate soundtrack.
  execFileSync('ffmpeg', ['-v', 'error', '-i', master, '-vn', join(dir, 'preview', 'music.wav')])
  const current = await (await fetch(base + '/api/preview/' + id + '/manifest')).json()
  const request = { name: 'Com trilha', seconds: 1, revision: current.revision, reuse: true }
  const legacy = await post('versions/' + id, request)
  const archive = join(dir, 'versions', legacy.id)
  await copyFile(master, join(dir, 'exports', legacy.id + '.mp4'))
  await writeFile(
    join(archive, 'export.json'),
    JSON.stringify({ bytes: (await readFile(master)).length }),
  )
  await page.reload()
  await button('Exportar').click()
  await page.getByText(/Áudio original do MP4, Música/).waitFor()
  await button('Exportar MP4').click()
  await link.waitFor()
  const mixed = await post('versions/' + id, request)
  assert.notEqual(mixed.id, legacy.id)
  assert.equal(mixed.movie.mixed, true)
  assert.equal(await link.getAttribute('href'), '/api/versions/' + id + '/' + mixed.id + '/movie')
  console.log('Exportação antiga preservada sem substituir a nova mixagem.')
  assert.deepEqual(errors, [])
  await writeFile(join(dir, 'preview', 'scene.js'), 'export default function f(){}')
  const stale = await fetch(base + '/api/versions/' + id, {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ seconds: 1, name: 'Versão anterior', revision: m.revision }),
  })
  assert.equal(stale.status, 409)
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
  await rm(tmp, { recursive: true, force: true })
}
