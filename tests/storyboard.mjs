import assert from 'node:assert/strict'
import { once } from 'node:events'
import { copyFile, cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { studio } from '../server/start.mjs'

// Comments on storyboard images, the request that carries them, and whose turn it is at home.
const root = await mkdtemp(join(tmpdir(), 'motion-storyboard-'))
const channelsPath = join(root, 'channels')
const app = studio({ channelsPath, cachePath: join(root, 'cache'), refsPath: join(root, 'references') })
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
  const channel = await post('channels', { name: 'Além do Óbvio' })
  const video = await post('channels/' + channel.id + '/videos', { title: 'Saturno', duration: 24 })
  const id = channel.id + '/' + video.id
  const dir = join(channelsPath, video.path)
  await mkdir(join(dir, 'storyboard'), { recursive: true })
  let n = 0
  for (const scene of [0, 1, 2])
    for (const still of [1, 4])
      await copyFile(
        'demo/stills/' + scene + '-' + still + '.jpg',
        join(dir, 'storyboard', '0' + ++n + '.jpg'),
      )

  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    })
  })
  const shot = async (name) => {
    if (process.env.STUDIO_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, name + '.png') })
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  const home = async (text) => {
    await page.goto(base + '/#/home')
    await page.locator('.video-card .turn', { hasText: text }).waitFor()
  }

  await page.goto(base)
  await home('Storyboard esperando sua aprovação')
  await page.goto(base + '/#/editor/' + id + '/storyboard')
  await page.locator('.ms-samples button').nth(2).click()
  await button('Circular').click()
  const area = await page.locator('.annotation-layer').boundingBox()
  await page.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.65, { steps: 8 })
  await page.mouse.up()
  await page
    .getByLabel('Comentário do quadro')
    .fill('Aproximar o planeta e deixar os anéis cruzarem o quadro')
  await shot('storyboard-comentario')
  await button('Próximo quadro').click()
  await page.getByText('Salve ou limpe o comentário deste quadro antes de trocar.').waitFor()
  await button('Salvar comentário').click()
  await page.locator('.ms-comments .note-card').waitFor()
  await button('Fechar').click()
  await page.locator('.ms-samples .count').waitFor()
  assert.equal(await page.locator('.ms-samples .count').count(), 1)
  await shot('storyboard')

  const { notes } = JSON.parse(await readFile(join(dir, 'review', 'notes.json'), 'utf8'))
  assert.equal(notes.length, 1)
  assert.equal(notes[0].src, 'storyboard/03.jpg')
  assert.equal(notes[0].mark.kind, 'circle')
  await home('1 comentário no storyboard para mandar')

  await page.goto(base + '/#/editor/' + id + '/storyboard')
  await button('Copiar comentários (1)').click()
  await page.waitForFunction(() => window.copied?.includes('Meus comentários'))
  const brief = await page.evaluate(() => window.copied)
  assert(brief.includes('Aproximar o planeta') && brief.includes('storyboard/03.jpg'))
  assert(brief.includes('Aguarde minha aprovação antes de animar'))
  const flat = await readFile(join(dir, 'review', notes[0].id + '-marked.jpg'))
  assert.equal(flat.readUIntBE(0, 3), 0xffd8ff)
  await home('Com o agente desde')
  await shot('com-o-agente')

  // A new image brings the video back to the director.
  await copyFile('demo/stills/1-0.jpg', join(dir, 'storyboard', '03.jpg'))
  await home('1 comentário no storyboard para mandar')
  await page.goto(base + '/#/editor/' + id + '/storyboard')
  await page.locator('.ms-samples button').nth(2).click()
  await button('Resolver').click()
  await button('Reabrir').waitFor()
  await button('Fechar').click()
  await page.locator('.ms-samples .count').waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 360, height: 780 })
  for (const name of ['Aprovar storyboard', 'Copiar pedido de storyboard']) {
    const box = await button(name).boundingBox()
    assert.ok(box && box.x >= 0 && box.x + box.width <= 360, name + ' deve caber na tela')
  }
  await shot('storyboard-estreito')
  await page.setViewportSize({ width: 1440, height: 900 })
  await button('Aprovar storyboard').click()
  await home('Storyboard aprovado, falta pedir a produção')

  // A final note can still be made after approval, before sending the production request.
  await page.goto(base + '/#/editor/' + id + '/storyboard')
  await page.locator('.ms-samples button').first().click()
  await button('Marcar ponto').click()
  await page.locator('.annotation-layer').click()
  await page.getByLabel('Comentário do quadro').fill('Manter o brilho na animação')
  await button('Salvar comentário').click()
  await page.locator('.ms-comments .note-card').waitFor()
  await button('Fechar').click()
  await button('Copiar pedido de produção').click()
  await page.waitForFunction(() => window.copied?.includes('Manter o brilho na animação'))
  const approved = await page.evaluate(() => window.copied)
  assert(approved.includes('amostra aprovada') && !approved.includes('Aproximar o planeta'))
  const [, marked] = approved.match(/review\/([\w-]+-marked\.jpg)/)
  assert.equal((await readFile(join(dir, 'review', marked))).readUIntBE(0, 3), 0xffd8ff)

  // Storyboard comments stay out of the player. Notes on the film show on their scene.
  await cp('demo', join(dir, 'preview'), { recursive: true })
  await page.goto(base + '/#/editor/' + id)
  await page.locator('.preview-plane iframe.active').waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.film-images img').length > 20)
  assert.equal(await page.locator('.note-tick').count(), 0)
  await page.locator('.scene[data-scene-index="1"]').click()
  await page.locator('.review-editor[data-frame="240"]').waitFor()
  await button('Desenhar seta').click()
  const plane = await page.locator('.annotation-layer').boundingBox()
  await page.mouse.move(plane.x + plane.width * 0.75, plane.y + plane.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(plane.x + plane.width * 0.55, plane.y + plane.height * 0.42, { steps: 6 })
  await page.mouse.up()
  await page.getByLabel('Comentário de direção').fill('O anel precisa girar mais devagar aqui')
  await shot('editor-anotando')
  await button('Salvar').click()
  await page.locator('.scene[data-scene-index="1"] .count').waitFor()
  assert.equal(await page.locator('.scene-row .count').count(), 1)
  await shot('editor-anotado')
  await home('1 nota para mandar ao agente')
  await page.goto(base + '/#/editor/' + id)
  await page.getByRole('button', { name: /Copiar correções/ }).click()
  await page.waitForFunction(() => window.copied?.includes('O anel precisa girar'))
  await home('Com o agente desde')
  await page.goto(base + '/#/editor/' + id)
  await page.locator('.preview-plane iframe.active').waitFor()
  await button('Marcar ponto').click()
  await page.locator('.annotation-layer').click()
  await page.getByLabel('Comentário de direção').fill('Outra nota na mesma prévia')
  await button('Salvar').click()
  await page.locator('.note-composer').waitFor({ state: 'detached' })
  await home('2 notas para mandar ao agente')
  assert.deepEqual(errors, [])
  console.log(
    'Comentários no storyboard, pedido com captura marcada, vez de cada um e contagem por cena OK.',
  )
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
  await rm(root, { recursive: true, force: true })
}
