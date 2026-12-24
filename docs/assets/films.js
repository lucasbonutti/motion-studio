// Three short vertical films for the demo editor. Each is a pure function of time, painted from
// back to front in a 1080 x 1920 frame. `fix` goes from 0 to 1 as the director's note is applied.
const TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a, b, t) => a + (b - a) * t
const ramp = (a, b, t) => {
  const u = clamp((t - a) / (b - a))
  return u * u * (3 - 2 * u)
}
const out = (a, b, t) => 1 - (1 - clamp((t - a) / (b - a))) ** 4
const prng = (s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
const sans = (size, weight = 700) => `${weight} ${size}px Inter, "Inter Variable", Arial, sans-serif`
const serif = (size) => `${size}px Georgia, "Times New Roman", serif`
const cache = {}
// Fixed texture is drawn once and reused on every frame.
function still(name, w, h, draw) {
  if (!cache[name]) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw(canvas.getContext('2d'), w, h)
    cache[name] = canvas
  }
  return cache[name]
}
function glow(c, x, y, r, inside, outside) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, inside)
  g.addColorStop(1, outside)
  c.fillStyle = g
  c.fillRect(x - r, y - r, 2 * r, 2 * r)
}
function grain(c, amount, dark, seed) {
  const tile = still('grain' + seed + dark, 256, 256, (g) => {
    const data = g.createImageData(256, 256)
    const rnd = prng(seed)
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i] = data.data[i + 1] = data.data[i + 2] = dark ? 0 : 255
      data.data[i + 3] = rnd() * 255
    }
    g.putImageData(data, 0, 0)
  })
  c.save()
  c.globalAlpha = amount
  c.fillStyle = c.createPattern(tile, 'repeat')
  c.fillRect(0, 0, 1080, 1920)
  c.restore()
}
function spaced(c, word, x, y, spacing) {
  c.letterSpacing = spacing + 'px'
  c.fillText(word, x + (c.textAlign === 'center' ? spacing / 2 : 0), y)
  c.letterSpacing = '0px'
}

// 1. The sea. A dive to the bottom, with a real depth scale.
const depth = (t) => 10935 * clamp(t / 7.6) ** 1.32
const places = [
  [200, 'a luz do dia vai embora', 'daylight fades'],
  [1000, 'nenhuma luz do Sol', 'no sunlight at all'],
  [3800, 'o Titanic', 'the Titanic'],
  [6000, 'planície abissal', 'the abyssal plain'],
  [8849, 'o Everest caberia aqui', 'Everest would fit here'],
  [10935, 'Fossa das Marianas', 'the Mariana Trench'],
]
const strands = Array.from({ length: 34 }, (_, i) => {
  const rnd = prng(700 + i * 91)
  rnd()
  return {
    x: (i / 33) * 2 - 1,
    long: 0.55 + rnd() * 0.75,
    phase: rnd() * TAU,
    thick: rnd(),
    sway: 0.5 + rnd(),
  }
})
const snow = Array.from({ length: 190 }, (_, i) => {
  const rnd = prng(31 + i * 57)
  rnd()
  return [rnd(), rnd(), rnd(), rnd()]
})
const mar = {
  back(c, t) {
    const d = depth(t) / 10935
    const g = c.createLinearGradient(0, 0, 0, 1920)
    const top = [mix(16, 2, d ** 0.4), mix(128, 14, d ** 0.4), mix(168, 34, d ** 0.4)]
    g.addColorStop(0, `rgb(${top})`)
    g.addColorStop(0.55, `rgb(${top.map((v) => v * 0.36)})`)
    g.addColorStop(1, '#01050c')
    c.fillStyle = g
    c.fillRect(0, 0, 1080, 1920)
    const light = (1 - ramp(0.02, 0.2, d)) * 0.4
    if (light > 0.01) {
      c.save()
      c.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 7; i++) {
        const x = 90 + i * 160 + Math.sin(t * 0.6 + i * 2) * 40
        const ray = c.createLinearGradient(0, -40, 0, 1250)
        ray.addColorStop(0, `rgba(150,225,235,${light * (0.4 + 0.3 * Math.sin(i * 4 + t))})`)
        ray.addColorStop(1, 'rgba(60,150,190,0)')
        c.fillStyle = ray
        c.beginPath()
        c.moveTo(x - 20, -40)
        c.lineTo(x + 50, -40)
        c.lineTo(x + 250, 1250)
        c.lineTo(x - 90, 1250)
        c.fill()
      }
      c.restore()
    }
    grain(c, 0.035, false, 5)
  },
  subject(c, t, fix) {
    const beat = Math.sin(t * 2.5)
    const pulse = 0.5 + 0.5 * beat
    const x = 566 + Math.sin(t * 0.55) * 30
    const y = 850 - 70 * ramp(0, 8, t) - pulse * 22
    const wide = 268 - 34 * pulse
    const tall = 236 + 30 * pulse
    const power = 0.6 + 0.42 * fix
    c.save()
    c.globalCompositeOperation = 'lighter'
    glow(c, x, y - 20, 640 + 260 * fix, `rgba(46,150,220,${0.26 * power})`, 'rgba(10,60,160,0)')
    glow(c, x, y - 60, 330, `rgba(110,220,255,${0.3 * power})`, 'rgba(40,120,255,0)')
    c.lineCap = 'round'
    for (const s of strands) {
      const inner = Math.abs(s.x) < 0.42
      const length = (inner ? 470 : 860) * s.long
      const root = x + s.x * wide * 0.9
      const g = c.createLinearGradient(0, y, 0, y + length)
      const tone = inner ? '255,150,196' : '112,208,255'
      g.addColorStop(0, `rgba(${tone},${(inner ? 0.62 : 0.42) * power})`)
      g.addColorStop(1, `rgba(${tone},0)`)
      c.strokeStyle = g
      c.lineWidth = inner ? 5 + s.thick * 11 : 1.6 + s.thick * 2.6
      c.beginPath()
      for (let i = 0; i <= 30; i++) {
        const u = i / 30
        const wave = Math.sin(u * (inner ? 7 : 5) - t * 2.4 + s.phase) * u * (inner ? 34 : 62) * s.sway
        c.lineTo(
          root + wave - s.x * u * 90 * (1 - pulse * 0.5),
          y + 8 - (1 - s.x * s.x) * 20 + u * length,
        )
      }
      c.stroke()
    }
    // The bell, from the outer skin to the glowing gut
    const bell = (k, lift = 0) => {
      c.beginPath()
      c.moveTo(x - wide * k, y + lift)
      c.bezierCurveTo(
        x - wide * 1.12 * k,
        y - tall * 1.32 * k,
        x + wide * 1.12 * k,
        y - tall * 1.32 * k,
        x + wide * k,
        y + lift,
      )
      for (let i = 8; i > 0; i--) {
        const a = x - wide * k + ((i - 0.5) / 8) * 2 * wide * k
        c.quadraticCurveTo(
          a,
          y + lift + 34 * k + beat * 6,
          x - wide * k + ((i - 1) / 8) * 2 * wide * k,
          y + lift,
        )
      }
      c.closePath()
    }
    const skin = c.createRadialGradient(x - 60, y - tall * 0.7, 20, x, y - 60, wide * 1.25)
    skin.addColorStop(0, `rgba(190,240,255,${0.5 * power})`)
    skin.addColorStop(0.5, `rgba(60,150,235,${0.3 * power})`)
    skin.addColorStop(0.86, `rgba(90,200,255,${0.42 * power})`)
    skin.addColorStop(1, `rgba(180,245,255,${0.75 * power})`)
    c.fillStyle = skin
    bell(1)
    c.fill()
    c.strokeStyle = `rgba(196,246,255,${0.75 * power})`
    c.lineWidth = 3
    c.stroke()
    c.fillStyle = `rgba(255,140,190,${0.22 * power})`
    bell(0.6, -34)
    c.fill()
    c.lineWidth = 2
    for (let i = -5; i <= 5; i++) {
      c.strokeStyle = `rgba(170,235,255,${0.3 * power})`
      c.beginPath()
      c.moveTo(x + i * wide * 0.17, y + 6)
      c.quadraticCurveTo(x + i * wide * 0.21, y - tall * 0.7, x, y - tall * 0.97)
      c.stroke()
    }
    glow(
      c,
      x,
      y - tall * 0.42,
      130 + 60 * fix,
      `rgba(255,190,214,${0.75 * power})`,
      'rgba(255,90,170,0)',
    )
    c.restore()
  },
  detail(c, t, fix, lang) {
    const d = depth(t)
    c.save()
    c.globalCompositeOperation = 'lighter'
    for (const [a, b, k, h] of snow) {
      const y = ((((b * 2100 - d * 0.22 * (0.4 + k) - t * 14) % 2100) + 2100) % 2100) - 90
      const r = 0.9 + k * k * 4
      c.fillStyle = `rgba(190,230,255,${(0.14 + 0.45 * h) * (0.7 + 0.6 * fix)})`
      c.beginPath()
      c.arc(a * 1080 + Math.sin(t + h * 20) * 12, y, r, 0, TAU)
      c.fill()
    }
    c.restore()
    // One kilometre is 460 px on the ruler. The middle of the frame is where we are.
    const px = (m) => 960 + (m - d) * 0.46
    c.fillStyle = '#d7f1ff'
    for (let m = Math.max(0, Math.floor((d - 2200) / 100) * 100); m < d + 2200 && m <= 10935; m += 100) {
      const y = px(m)
      const major = m % 1000 === 0
      c.globalAlpha = (major ? 0.9 : 0.36) * (1 - ramp(620, 900, Math.abs(y - 960)))
      c.fillRect(0, y, major ? 74 : 34, major ? 4 : 2)
      if (major) {
        c.font = sans(26, 600)
        c.fillText((m / 1000).toFixed(0) + ' km', 90, y + 11)
      }
    }
    c.textAlign = 'right'
    c.font = sans(33, 560)
    for (const [m, pt, en] of places) {
      const y = px(m)
      c.globalAlpha = 1 - ramp(330, 640, Math.abs(y - 960))
      if (c.globalAlpha < 0.01) continue
      c.fillStyle = '#8fd9ff'
      c.fillRect(1010, y - 1, 70, 3)
      c.fillStyle = '#e9f8ff'
      c.fillText(lang === 'en' ? en : pt, 990, y + 11)
    }
    c.globalAlpha = 1
    c.textAlign = 'left'
  },
  title(c, t, fix, lang) {
    const number = Math.round(depth(t)).toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')
    c.fillStyle = '#f0fbff'
    c.font = sans(196, 780)
    c.letterSpacing = '-12px'
    c.fillText(number, 74, 1694)
    const w = c.measureText(number).width
    c.letterSpacing = '0px'
    c.font = sans(76, 500)
    c.fillStyle = '#8fd9ff'
    c.fillText('m', 92 + w, 1694)
    c.font = sans(50, 560)
    c.fillStyle = '#d3eefc'
    c.fillText(lang === 'en' ? 'Where the light ends' : 'Onde a luz acaba', 80, 1772)
  },
}

// 2. Compound interest. The curve and the totals are the real maths of the title.
const saved = (month) => (100 * (1.01 ** month - 1)) / 0.01
const juros = {
  back(c) {
    c.fillStyle = '#f1e7d3'
    c.fillRect(0, 0, 1080, 1920)
    c.fillStyle = '#17352a'
    for (let i = 0; i < 6; i++) {
      c.globalAlpha = 0.13
      c.fillRect(80, 1520 - i * 170, 920, 2)
    }
    c.globalAlpha = 1
    grain(c, 0.06, true, 9)
  },
  subject(c, t, fix) {
    const max = saved(360)
    for (let i = 0; i < 30; i++) {
      const h = (saved((i + 1) * 12) / max) * 860 * out(0.3 + i * 0.055, 1.5 + i * 0.055, t)
      const x = 80 + i * 30.9
      const last = i === 29
      const tone = last
        ? [mix(18, 255, fix), mix(110, 84, fix), mix(72, 28, fix)]
        : [mix(18, 190, fix), mix(110, 196, fix), mix(72, 172, fix)]
      c.fillStyle = `rgb(${tone})`
      c.fillRect(
        x - (last ? 14 * fix : 0),
        1520 - h - (last ? 26 * fix : 0),
        23 + (last ? 14 * fix : 0),
        h + (last ? 26 * fix : 0),
      )
      // A lighter side gives the bars a body.
      c.fillStyle = 'rgba(255,255,255,.17)'
      c.fillRect(
        x - (last ? 14 * fix : 0),
        1520 - h - (last ? 26 * fix : 0),
        7,
        h + (last ? 26 * fix : 0),
      )
    }
    c.fillStyle = '#17352a'
    c.fillRect(80, 1520, 920, 5)
  },
  detail(c, t, fix, lang) {
    // What actually left the pocket: 100 a month.
    const p = ramp(1.4, 2.8, t)
    if (p <= 0) return
    const y = (m) => 1520 - ((m * 100) / saved(360)) * 860
    c.strokeStyle = '#17201b'
    c.lineWidth = 6
    c.setLineDash([4, 15])
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(80, 1520)
    c.lineTo(mix(80, 1000, p), y(360 * p))
    c.stroke()
    c.setLineDash([])
    c.lineCap = 'butt'
    c.globalAlpha = ramp(2.3, 3, t)
    c.fillStyle = '#17201b'
    c.font = sans(33, 600)
    c.fillText(lang === 'en' ? 'You put in 36,000' : 'Você guardou R$ 36.000', 84, 1395)
    c.fillRect(100, 1412, 3, 84)
    c.font = sans(30, 560)
    c.fillText(lang === 'en' ? 'year 1' : 'ano 1', 80, 1580)
    c.textAlign = 'right'
    c.fillText(lang === 'en' ? 'year 30' : 'ano 30', 1000, 1580)
    c.textAlign = 'left'
    c.globalAlpha = 1
  },
  title(c, t, fix, lang) {
    const en = lang === 'en'
    c.fillStyle = '#17201b'
    c.font = sans(104, 760)
    c.letterSpacing = '-6px'
    c.fillText(en ? '100 a month.' : 'R$ 100 por mês.', 78, 250)
    c.fillStyle = '#0f7a4c'
    const total = saved(360) * ramp(0.3, 3, t)
    c.font = sans(en ? 178 : 150, 800)
    c.letterSpacing = '-9px'
    c.fillText((en ? '' : 'R$ ') + Math.round(total).toLocaleString(en ? 'en-US' : 'pt-BR'), 74, 432)
    c.letterSpacing = '0px'
    c.fillStyle = '#17201b'
    c.font = sans(40, 540)
    c.fillText(en ? '30 years at 1% a month' : '30 anos a 1% ao mês', 82, 508)
  },
}

// 3. Ariadne's thread. Every wall has one gap, and the thread really goes through all of them.
const gaps = [1.571, 4.35, 0.62, 3.5, 5.75, 2.15, 4.9, 1.2]
const ringOf = (k) => 440 - k * 47
const route = (() => {
  const points = [
    [0, 640],
    [0, 520],
  ]
  for (let k = 0; k < gaps.length; k++) {
    const next = gaps[k + 1]
    const r = ringOf(k) - 23.5
    points.push([Math.cos(gaps[k]) * ringOf(k), Math.sin(gaps[k]) * ringOf(k)])
    if (next === undefined) break
    let turn = next - gaps[k]
    if (k % 2) turn = turn > 0 ? turn - TAU : turn
    else turn = turn < 0 ? turn + TAU : turn
    const n = Math.ceil(Math.abs(turn) / 0.05)
    for (let i = 0; i <= n; i++) {
      const a = gaps[k] + (turn * i) / n
      points.push([Math.cos(a) * r, Math.sin(a) * r])
    }
  }
  points.push([0, 0])
  return points
})()
const steps = route.map((p, i) => (i ? Math.hypot(p[0] - route[i - 1][0], p[1] - route[i - 1][1]) : 0))
const length = steps.reduce((a, b) => a + b)
const fio = {
  back(c) {
    c.fillStyle = '#c04a26'
    c.fillRect(0, 0, 1080, 1920)
    glow(c, 540, 1010, 980, 'rgba(238,122,62,.6)', 'rgba(150,42,20,0)')
    // The meander border of Greek pottery
    c.strokeStyle = '#1b0f0b'
    c.lineWidth = 13
    for (const [y, flip] of [
      [70, 1],
      [1850, -1],
    ]) {
      c.beginPath()
      for (let x = -40; x < 1120; x += 104)
        for (const [a, b] of [
          [0, 34],
          [0, -34],
          [78, -34],
          [78, 14],
          [32, 14],
          [32, -8],
          [54, -8],
        ])
          a === 0 && b === 34 ? c.moveTo(x + a, y + b * flip) : c.lineTo(x + a, y + b * flip)
      c.stroke()
      c.fillStyle = '#1b0f0b'
      c.fillRect(0, y - 62, 1080, 8)
      c.fillRect(0, y + 54, 1080, 8)
    }
    grain(c, 0.13, true, 12)
  },
  subject(c, t) {
    c.save()
    c.translate(540, 1080)
    c.rotate(0.05 * Math.sin(t * 0.35))
    c.strokeStyle = '#1b0f0b'
    c.lineWidth = 19
    gaps.forEach((gap, k) => {
      const r = ringOf(k)
      const open = 31 / r
      const p = out(0.1 + k * 0.13, 1.5 + k * 0.13, t)
      c.beginPath()
      c.arc(0, 0, r, gap + open, gap + open + (TAU - 2 * open) * p)
      c.stroke()
    })
    c.restore()
  },
  detail(c, t, fix) {
    const goal = length * (0.1 + 0.9 * ramp(0.7, 7.6, t))
    c.save()
    c.translate(540, 1080)
    c.rotate(0.05 * Math.sin(t * 0.35))
    // The bull waits in the middle.
    const s = out(1.2, 2.2, t)
    c.save()
    c.scale(s * 0.82, s * 0.82)
    c.fillStyle = '#1b0f0b'
    c.beginPath()
    c.moveTo(-34, -26)
    c.bezierCurveTo(-96, -20, -98, -76, -70, -98)
    c.bezierCurveTo(-74, -58, -48, -52, 0, -50)
    c.bezierCurveTo(48, -52, 74, -58, 70, -98)
    c.bezierCurveTo(98, -76, 96, -20, 34, -26)
    c.bezierCurveTo(46, 10, 26, 34, 22, 62)
    c.quadraticCurveTo(0, 84, -22, 62)
    c.bezierCurveTo(-26, 34, -46, 10, -34, -26)
    c.fill()
    c.restore()
    c.lineJoin = c.lineCap = 'round'
    c.beginPath()
    let left = goal
    let tip = route[0]
    c.moveTo(...tip)
    for (let i = 1; i < route.length && left > 0; i++) {
      const u = Math.min(1, left / steps[i])
      tip = [mix(route[i - 1][0], route[i][0], u), mix(route[i - 1][1], route[i][1], u)]
      c.lineTo(...tip)
      left -= steps[i]
    }
    if (fix > 0) {
      c.shadowColor = '#ffdf8f'
      c.shadowBlur = 34 * fix
    }
    c.strokeStyle = `rgb(255,${Math.round(mix(236, 222, fix))},${Math.round(mix(208, 140, fix))})`
    c.lineWidth = mix(6, 17, fix)
    c.stroke()
    c.shadowBlur = 0
    c.fillStyle = '#fff6e2'
    c.beginPath()
    c.arc(...tip, 15 + 5 * fix + 3 * Math.sin(t * 6), 0, TAU)
    c.fill()
    c.restore()
  },
  title(c, t, fix, lang) {
    c.textAlign = 'center'
    c.fillStyle = '#1b0f0b'
    const en = lang === 'en'
    c.font = 'italic ' + serif(76)
    c.fillText(en ? 'The thread of' : 'O fio de', 540, 296)
    c.font = 'bold ' + serif(174)
    c.fillStyle = '#fff0d6'
    spaced(c, 'Ariadne', 540, 460, -4)
    c.textAlign = 'left'
  },
}

const films = { mar, juros, fio }
export function paint(id, c, t, fix, lang = 'pt') {
  for (const layer of ['back', 'subject', 'detail', 'title']) {
    c.save()
    films[id][layer](c, t, fix, lang)
    c.restore()
  }
}
// The editor's isolated stage has no style sheet, so the typeface is loaded here.
export async function ready() {
  const url = new URL('inter.woff2', import.meta.url).href
  const face = new FontFace('Inter', `url(${url})`, { weight: '100 900' })
  document.fonts.add(await face.load().catch(() => face))
}
