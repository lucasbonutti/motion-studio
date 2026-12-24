import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { studio } from '../server/start.mjs'

const tmp = await mkdtemp(join(tmpdir(), 'studio-browser-'))
const app = studio({
  channelsPath: join(tmp, 'Canais'),
  cachePath: join(tmp, 'preview'),
  // A separate worktree has no library of its own.
  ...(process.env.STUDIO_REFS && { refsPath: process.env.STUDIO_REFS }),
})
let browser
try {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 210))
  })
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    if (process.env.STUDIO_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, name + '.png') })
  }
  const checkWidth = async () =>
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
      'A página ultrapassa a largura da tela.',
    )
  const button = (name) => page.getByRole('button', { name, exact: true })
  const menu = (name) => page.getByRole('navigation').getByRole('link', { name, exact: true })
  await page.goto(base)
  await page.getByRole('heading', { name: 'Crie o primeiro canal' }).waitFor()
  await shot('inicio')
  console.log('inicio', await page.title())
  await button('Novo canal').click()
  await page.locator('input[name=name]').fill('Canal Órbita')
  await shot('cadastro')
  await button('Criar canal').click()
  await page.getByRole('heading', { name: 'Canal Órbita' }).waitFor()
  await button('Novo vídeo').click()
  await page.locator('input[name=title]').fill('O tempo e o espaço')
  assert.equal(await page.locator('input[name=duration]').inputValue(), '70')
  await button('Criar vídeo').click()
  await page.getByRole('heading', { name: 'O tempo e o espaço' }).waitFor()
  await page.locator('textarea[aria-label="Roteiro"]').waitFor()
  await button('Editar dados do vídeo').click()
  await page.locator('select[name=status]').selectOption('Em revisão')
  await button('Salvar alterações').click()
  const stage = page.getByLabel('Etapa', { exact: true })
  await page.waitForFunction(() => document.querySelector('.stage-select')?.value === 'Em revisão')
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.stage-select')?.value === 'Em revisão')
  await stage.selectOption('Concluído')
  await page.waitForFunction(() => document.querySelector('.stage-select')?.value === 'Concluído')
  for (const action of ['Arquivar', 'Restaurar']) {
    await button('Editar dados do vídeo').click()
    await button(action).click()
    await page.locator('dialog').waitFor({ state: 'detached' })
  }
  await page.getByRole('link', { name: 'Voltar' }).click()
  await page.locator('.video-list').waitFor()
  await shot('canal')
  await menu('Canais').click()
  await page.locator('.channel-card').first().waitFor()
  await page.keyboard.press('Meta+k')
  await page.locator('.quick input').fill('espaco')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'O tempo e o espaço' }).waitFor()
  await page.goto(base)
  console.log('canal + vídeo, alteração, reabertura, arquivo e busca OK')
  await menu('Referências').click()
  await page.locator('.ref-card').first().waitFor()
  const total = await page.locator('.ref-card').count()
  console.log('referências', total)
  assert(total > 0)
  await button('TikTok').click()
  assert((await page.locator('.ref-card').count()) < total)
  await button('Todas').click()
  await page.getByLabel('Formato', { exact: true }).selectOption('Verticais de 60 a 90 s')
  console.log('verticais prioritários', await page.locator('.ref-card').count())
  await page.getByLabel('Formato', { exact: true }).selectOption('Todos os formatos')
  await page.locator('.ref-card').first().hover()
  await page.locator('.ref-card .save').first().click()
  await shot('referencias')
  await menu('Favoritos').click()
  await page.reload()
  await page.locator('.ref-card').first().waitFor()
  assert.equal(await page.locator('.ref-card').count(), 1)
  await page.locator('.ref-main').first().click()
  await page.locator('.ref-detail').waitFor()
  const href = await page.getByText('Análise completa', { exact: true }).getAttribute('href')
  assert.equal((await page.request.head(base + href)).status(), 200)
  await page.locator('dialog .tech-links button').first().click()
  await page.locator('.tech-detail').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.ref-detail').waitFor()
  await page.keyboard.press('Escape')
  await menu('Técnicas').click()
  await page.locator('.tech-card').first().waitFor()
  console.log('técnicas', await page.locator('.tech-card').count())
  await shot('tecnicas')
  await page.locator('.tech-card').first().click()
  await button('Fechar').click()
  await menu('Vídeos').click()
  await page.locator('.video-card').first().waitFor()
  await page.setViewportSize({ width: 1280, height: 800 })
  await checkWidth()
  await shot('com-canal')
  await page.setViewportSize({ width: 390, height: 844 })
  await checkWidth()
  assert.equal(await page.locator('.stage').evaluate((el) => el.clientWidth), 390)
  await shot('celular')
  await button('Abrir menu').click()
  await menu('Referências').click()
  await page.locator('.filters').waitFor()
  await checkWidth()
  await page.waitForLoadState('networkidle')
  await page
    .locator('.ref-card img')
    .first()
    .evaluate((img) => img.decode())
  await shot('celular-referencias')
  await button('Abrir menu').click()
  await menu('Vídeos').click()
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.locator('main').getByRole('button', { name: 'Novo canal' }).click()
  await page.locator('input[name=name]').fill('Canal 2')
  await button('Criar canal').click()
  await page.getByRole('heading', { name: 'Canal 2' }).waitFor()
  await menu('Vídeos').click()
  await button('Novo vídeo').click()
  const chooser = page.getByRole('combobox', { name: 'Canal', exact: true })
  await chooser.selectOption({ label: 'Canal Órbita' })
  const selectedChannel = await chooser.inputValue()
  await page.locator('input[name=title]').fill('Vídeo em outro canal')
  await button('Criar vídeo').click()
  await page.getByRole('heading', { name: 'Vídeo em outro canal' }).waitFor()
  assert.equal(
    await page.getByRole('link', { name: 'Voltar' }).getAttribute('href'),
    '#/canais/' + selectedChannel,
  )
  await playbackTest(page, tmp)
  assert.deepEqual(errors, [])
  console.log('Favoritos, filtros, fichas, navegação móvel e desktop OK.')
} finally {
  await browser?.close()
  app.closeAllConnections()
  app.close()
  await rm(tmp, { recursive: true, force: true })
}

// Exercise both video sources without playing any item from the real library.
async function playbackTest(page, root) {
  const refs = join(root, 'test-refs')
  await mkdir(join(refs, 'X'), { recursive: true })
  const file = 'X/controle.mp4'
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=108x192:r=24:d=2',
    '-an',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    join(refs, file),
  ])
  await writeFile(
    join(refs, 'catalogo.json'),
    JSON.stringify([
      {
        id: 'X-001',
        arquivo: file,
        plataforma: 'X',
        assunto: 'Teste de reprodução',
        duracao_s: 2,
        largura: 108,
        altura: 192,
        autor: 'Teste',
      },
    ]),
  )
  const local = studio({
    channelsPath: join(root, 'vazio'),
    refsPath: refs,
    cachePath: join(root, 'compat'),
  })
  local.listen(0, '127.0.0.1')
  try {
    await once(local, 'listening')
    await page.goto('http://127.0.0.1:' + local.address().port + '/#/referencias')
    await page.locator('.ref-main').click()
    for (const mode of ['original', 'compatível']) {
      if (mode === 'compatível') await page.getByText('Usar versão compatível').click()
      const player = page.locator('video')
      await player.evaluate(async (el) => {
        el.muted = true
        await el.play()
      })
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0.1, null, {
        timeout: 5000,
      })
      await player.evaluate((el) => {
        el.pause()
        el.currentTime = 1
      })
      await page.waitForFunction(() => !document.querySelector('video').seeking, null, { timeout: 5000 })
      assert.equal(await player.evaluate((el) => el.videoWidth), 108)
      console.log('Reprodução e busca no tempo OK · ' + mode)
    }
  } finally {
    local.closeAllConnections()
    local.close()
  }
}
