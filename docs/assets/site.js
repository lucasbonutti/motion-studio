const el = (selector) => document.querySelector(selector)
const all = (selector) => [...document.querySelectorAll(selector)]
const url = new URL(location.href)
let pt = (url.searchParams.get('lang') || navigator.language).toLowerCase().startsWith('pt')
const texts = all('[data-pt]').map((node) => [node, node.textContent])
const pictures = all('[data-alt-pt]').map((node) => [node, node.alt])
const labels = all('[data-aria-pt]').map((node) => [node, node.getAttribute('aria-label')])
const steps = all('[data-shot]')
const docs = el('[data-doc]')
const repo = docs.href
const calm = matchMedia('(prefers-reduced-motion: reduce)')

// The editor is the real app, running on demo data in editor/. It arrives as a picture cut along
// its own panels, in depth, and the live app takes over once the pieces have closed.
// x, y, width, height and height above the page, in the pixels of the 1440 x 780 picture.
const cuts = [
  [0, 0, 1440, 44, 40],
  [6, 44, 264, 525, 90],
  [276, 44, 836, 525, 0],
  [1118, 44, 316, 525, 90],
  [6, 575, 1428, 199, 150],
  [287, 225, 36, 156, 190],
  [578, 95, 233, 415, 130],
  [1119, 126, 314, 102, 210],
]
const screen3d = el('#screen')
const layers = el('.layers')
const wake = el('#wake')
const pose = { kick: 0, flat: false }
const compact = () => screen3d.clientWidth < 700
let app
let ready = false
const films = {
  mar: ['Make the jellyfish glow more.', 'Faça a água-viva brilhar mais.'],
  juros: ['Highlight only the last bar.', 'Destaque só a última barra.'],
  fio: ['Make the thread thicker.', 'Engrosse o fio.'],
  saturno: ['Bring out the light on this ring.', 'Clareie um pouco a borda desse anel.'],
}
let film = 'mar'

for (const cut of cuts) {
  const [x, y, w, h, z] = cut
  const place = (node, z) => {
    node.style.cssText = `left:${x / 14.4}%;top:${y / 7.8}%;width:${w / 14.4}%;height:${h / 7.8}%;`
    node.dataset.z = z
    layers.append(node)
  }
  // What a small piece covers stays dark when it lifts off.
  if (w < 1000 && h !== 525) place(document.createElement('b'), y === 126 ? 91 : 1)
  const layer = document.createElement('i')
  place(layer, z)
  layer.style.backgroundSize = `${144000 / w}% ${78000 / h}%`
  layer.style.backgroundPosition = `${w < 1440 ? (x / (1440 - w)) * 100 : 0}% ${(y / (780 - h)) * 100}%`
}

function fit() {
  if (!app) return
  // A phone gets the app's own narrow layout. Wider pages show the desktop one, reduced.
  const w = compact()
    ? screen3d.clientWidth
    : Math.max(1240, Math.min(1440, screen3d.clientWidth * 1.17))
  const scale = screen3d.clientWidth / w
  app.style.width = w + 'px'
  app.style.height = screen3d.clientHeight / scale + 'px'
  app.style.transform = `scale(${scale})`
}
function start() {
  if (app) return
  app = document.createElement('iframe')
  app.title = 'Motion Studio'
  app.src = 'editor/'
  app.allow = 'clipboard-write; fullscreen'
  screen3d.append(app)
  fit()
  new ResizeObserver(fit).observe(screen3d)
}
const send = (show) =>
  ready && app.contentWindow.postMessage({ show, film, english: !pt }, location.origin)
const captions = {
  start: [
    'This is the real editor, with a demo project and a simulated agent. Press play, draw on the frame or copy the corrections. Its interface is in Brazilian Portuguese.',
    'Este é o editor de verdade, com um projeto de demonstração e um agente simulado. Dê play, desenhe no quadro ou copie as correções.',
  ],
  noted: [
    'Your note is saved. On your Mac it becomes a request to your agent, with the frame and the drawing.',
    'Sua nota foi salva. No seu Mac, ela vira um pedido para o agente, com o quadro e o desenho.',
  ],
}
let caption = 'start'
const tell = () => (el('#caption').textContent = captions[caption][+pt])

// The request beside the editor: off, note, work, done
const agent = el('#agent')
const request = el('#prompt')
let typing
function turn(state) {
  agent.dataset.state = state
  if (state === 'off') return
  clearInterval(typing)
  if (state !== 'note') return void (request.textContent = films[film][+pt])
  const text = films[film][+pt]
  if (calm.matches) return void (request.textContent = text)
  let n = 0
  request.textContent = ''
  typing = setInterval(() => {
    request.textContent = text.slice(0, ++n)
    if (n === text.length) clearInterval(typing)
  }, 26)
}
el('#send').onclick = () => {
  turn('work')
  send('apply')
}
el('#compare').onclick = () => send('compare')
el('#another').onclick = () => {
  const ids = Object.keys(films)
  film = ids[(ids.indexOf(film) + 1) % ids.length]
  turn('off')
  send(calm.matches ? 'editor' : 'play')
}
addEventListener('message', (e) => {
  if (!app || e.source !== app.contentWindow || e.origin !== location.origin) return
  const { demo, film: id } = e.data ?? {}
  if (demo === 'ready') {
    ready = true
    screen3d.dataset.ready = ''
  } else if (demo === 'note') {
    film = id
    turn('note')
  } else if (demo === 'revised') {
    film = id
    turn('work')
    setTimeout(() => agent.dataset.state === 'work' && turn('done'), 4000)
  } else if (demo === 'changed') turn('done')
  else if (captions[demo]) {
    caption = demo
    tell()
    // Their own note needs the panel the request was covering.
    turn('off')
  }
})
// On a touch screen the page keeps scrolling until the person asks for the editor.
if (matchMedia('(hover: none)').matches) {
  wake.hidden = false
  wake.onclick = () => {
    wake.hidden = true
    el('.studio').classList.add('awake')
  }
}

// The pieces close once, when the page opens, and the film starts in the live editor.
let born = 0
let begun = false
const landed = () => {
  screen3d.classList.add('live')
  if (begun) return
  begun = true
  send(calm.matches ? 'editor' : 'play')
  if (calm.matches) turn('note')
}
function assemble(dt, now) {
  if (!born) return
  const u = calm.matches ? 1 : Math.min(1, Math.max(0, (now - born - 250) / 1900))
  const apart = (1 - u) ** 3.4
  pose.kick *= Math.exp(-dt * 2.6)
  const kick = pose.kick > 0.004 ? Math.sin(Math.PI * Math.sqrt(pose.kick)) : 0
  const flat = u === 1 && !kick
  if (flat && ready && !begun) landed()
  if (flat && pose.flat) return
  pose.flat = flat
  const live = screen3d.classList.contains('live')
  const cut = !live && !compact()
  const e = apart * (cut ? 0.8 : 0.4) + kick * 0.12
  screen3d.classList.toggle('apart', !flat && cut)
  if (flat) return void (screen3d.style.transform = '')
  const wide = screen3d.offsetWidth
  screen3d.style.transform = `perspective(${wide * 1.55}px) rotateX(${e * 40}deg) rotateY(${e * -13}deg) rotateZ(${e * 7}deg) scale(${1 - e * 0.13})`
  if (!cut) return
  for (const node of layers.children)
    node.style.transform = `translateZ(${((node.dataset.z * wide) / 1440) * e * 1.5}px)`
}
const cover = el('#screen img')
cover
  .decode()
  .catch(() => {})
  .then(() => {
    born = performance.now()
    start()
  })
let last = performance.now()
requestAnimationFrame(function loop(now) {
  assemble(Math.min(0.05, (now - last) / 1000), now)
  last = now
  requestAnimationFrame(loop)
})

// A step below opens the same place in the editor above.
steps.forEach((button) => {
  button.onclick = () => {
    el('.studio').scrollIntoView({ block: 'center' })
    pose.kick = calm.matches ? 0 : 1
    turn(button.dataset.shot === 'editor' ? 'note' : 'off')
    send(button.dataset.shot)
  }
})

function translate() {
  document.documentElement.lang = pt ? 'pt-BR' : 'en'
  document.title = pt
    ? 'Motion Studio · Dirija motion graphics no seu Mac'
    : 'Motion Studio · Direct motion graphics on your Mac'
  texts.forEach(([node, english]) => (node.textContent = pt ? node.dataset.pt : english))
  labels.forEach(([node, english]) =>
    node.setAttribute('aria-label', pt ? node.dataset.ariaPt : english),
  )
  pictures.forEach(([node, english]) => (node.alt = pt ? node.dataset.altPt : english))
  all('[data-lang]').forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.lang === document.documentElement.lang)),
  )
  docs.href = repo + (pt ? '/blob/main/README.pt-BR.md' : '#readme')
  tell()
  clearInterval(typing)
  request.textContent = films[film][+pt]
  send()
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

// The whole command block is always in the page, so it can be copied at any moment.
if (!calm.matches && 'IntersectionObserver' in window) {
  const code = el('#commands')
  const full = code.textContent
  const typed = document.createElement('span')
  const rest = document.createElement('span')
  const caret = document.createElement('i')
  rest.className = 'rest'
  code.replaceChildren(typed, caret, rest)
  rest.textContent = full
  let n = 0
  const type = () => {
    n = Math.min(full.length, n + (n < 53 ? 2 : 1))
    typed.textContent = full.slice(0, n)
    rest.textContent = full.slice(n)
    if (n < full.length) setTimeout(type, full[n - 1] === '\n' ? 260 : 24)
  }
  const seen = new IntersectionObserver(
    ([entry]) => entry.isIntersecting && (seen.disconnect(), setTimeout(type, 350)),
    { threshold: 0.45 },
  )
  seen.observe(code)
}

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
