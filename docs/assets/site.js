const el = (selector) => document.querySelector(selector)
const all = (selector) => [...document.querySelectorAll(selector)]
const url = new URL(location.href)
let pt = (url.searchParams.get('lang') || navigator.language).toLowerCase().startsWith('pt')
const texts = all('[data-pt]').map((node) => [node, node.textContent])
const labels = all('[data-aria-pt]').map((node) => [node, node.getAttribute('aria-label')])
const demo = el('.stage')
const planet = el('.planet')
const moon = el('.moon')
const frame = el('#frame')
const time = el('#time')
const play = el('#playback')
const cue = el('#cue')
const marker = [el('.pointer'), el('.callout')]
const popup = el('#zoom')
const image = el('#screen img')
const steps = all('[data-shot]')
const docs = el('[data-doc]')
const repo = docs.href
const noteFrame = 102
let raf = 0

// Render the same camera position for any given frame, including when scrubbing backwards.
function seek(value) {
  const f = Number(value)
  const u = f / 239
  const d = u - noteFrame / 239
  frame.value = f
  time.value =
    '00:' + String(Math.floor(f / 30)).padStart(2, '0') + ':' + String(f % 30).padStart(2, '0')
  frame.setAttribute('aria-valuetext', time.value)
  el('.scrub').style.setProperty('--progress', 100 * u + '%')
  planet.style.transform =
    'translate(' +
    d * -7 +
    '%,' +
    (-50 + d * 5) +
    '%) rotate(' +
    (-25 + 19 * d) +
    'deg) scale(' +
    (1 + 0.39 * d) +
    ')'
  moon.style.transform = 'translate(' + d * 330 + '%,' + d * -210 + '%) scale(' + (1 - d * 0.4) + ')'
  el('.sun').style.opacity = 0.8 + 0.2 * Math.cos(d * 14)
  for (const node of marker)
    node.style.opacity = Math.max(0, 1 - Math.max(0, Math.abs(f - noteFrame) - 16) / 12)
}

function transport() {
  play.setAttribute('aria-label', raf ? (pt ? 'Pausar' : 'Pause') : pt ? 'Reproduzir' : 'Play')
  el('#playback use').setAttribute('href', raf ? '#pause' : '#play')
}
function pause() {
  cancelAnimationFrame(raf)
  raf = 0
  transport()
}
play.onclick = () => {
  if (raf) return pause()
  const start = performance.now() - (frame.valueAsNumber === 239 ? 0 : (frame.valueAsNumber * 1000) / 30)
  function tick(now) {
    const next = Math.max(0, Math.floor((now - start) * 0.03))
    seek(Math.min(239, next))
    if (next >= 239) pause()
    else raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  transport()
}
frame.oninput = () => {
  pause()
  seek(frame.valueAsNumber)
}
cue.onclick = () => {
  pause()
  seek(noteFrame)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
seek(noteFrame)

function stars() {
  const canvas = el('#stars')
  const scale = Math.min(devicePixelRatio, 2)
  const w = (canvas.width = Math.round(canvas.clientWidth * scale))
  const h = (canvas.height = Math.round(canvas.clientHeight * scale))
  const c = canvas.getContext('2d')
  let seed = 23
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let n = 0; n < 1750; n++) {
    const x = rnd() * w,
      y = rnd() * h,
      a = rnd() ** 7,
      r = (0.25 + 0.88 * a) * scale
    c.fillStyle = n % 4 ? '#c4ddff' : '#ffddb3'
    c.globalAlpha = 0.16 + 0.8 * a
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
    if (a > 0.94) {
      c.globalAlpha = 0.15
      c.fillRect(x - 4 * r, y - 0.25 * r, 8 * r, 0.5 * r)
      c.fillRect(x - 0.25 * r, y - 4 * r, 0.5 * r, 8 * r)
    }
  }
}
new ResizeObserver(stars).observe(demo)

function choose(button) {
  steps.forEach((item) => item.setAttribute('aria-pressed', String(item === button)))
  image.src = 'assets/' + button.dataset.shot + '.png'
  image.alt = button.querySelector('strong').textContent
}
steps.forEach((button) => (button.onclick = () => choose(button)))
el('#screen').onclick = () => {
  const enlarged = el('#zoom img')
  enlarged.src = image.src
  enlarged.alt = image.alt
  popup.showModal()
}
popup.onclick = (e) => {
  if (e.target === popup || e.target.closest('button')) popup.close()
}

function translate() {
  document.documentElement.lang = pt ? 'pt-BR' : 'en'
  document.title = pt
    ? 'Motion Studio · Dirija motion graphics no seu Mac'
    : 'Motion Studio · Direct motion graphics on your Mac'
  texts.forEach(([node, english]) => (node.textContent = pt ? node.dataset.pt : english))
  labels.forEach(([node, english]) =>
    node.setAttribute('aria-label', pt ? node.dataset.ariaPt : english),
  )
  all('[data-lang]').forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.lang === document.documentElement.lang)),
  )
  docs.href = repo + (pt ? '/blob/main/README.pt-BR.md' : '#readme')
  transport()
  choose(el('[data-shot][aria-pressed="true"]'))
}
for (const button of all('[data-lang]')) {
  button.onclick = () => {
    pt = button.dataset.lang === 'pt-BR'
    translate()
    const nav = new URL(location.href)
    nav.searchParams.set('lang', document.documentElement.lang)
    history.replaceState(null, '', nav)
  }
}
translate()

let reset
el('#copy-button').onclick = async () => {
  const text = el('#copy-button span')
  const source = el('#commands')
  try {
    await navigator.clipboard.writeText(source.textContent)
    text.textContent = pt ? 'Copiado' : 'Copied'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(source)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    text.textContent = pt ? 'Use ⌘C' : 'Press ⌘C'
  }
  clearTimeout(reset)
  reset = setTimeout(() => (text.textContent = pt ? 'Copiar' : 'Copy'), 2300)
}
