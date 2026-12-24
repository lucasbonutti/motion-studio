// Precompute the two fixed lighting setups. All lengths are in planetary radii,
// with the observer on +Z. Shadows use the same geometry as the visible rings.
const TAU = Math.PI * 2
const clamp = (x) => Math.min(Math.max(0, x), 1)
const ramp = (a, b, t) => {
  const u = clamp((t - a) / (b - a))
  return u * u * (3 - 2 * u)
}
const prng = (s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
const random = prng(814)
const noise = Float32Array.from({ length: 8192 }, () => random() - 0.5)
function grain(x) {
  const i = Math.floor(x),
    f = x - i
  return noise[i & 8191] + (noise[(i + 1) & 8191] - noise[i & 8191]) * f * f * (3 - 2 * f)
}
function surface(w, h) {
  const can = document.createElement('canvas')
  can.width = w
  can.height = h
  return can.getContext('2d')
}
function gradient(c, x, y, r, inside, outside) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, inside)
  g.addColorStop(1, outside)
  c.fillStyle = g
  c.fillRect(x - r, y - r, 2 * r, 2 * r)
}
function night() {
  const c = surface(630, 1080),
    data = c.createImageData(630, 1080)
  const rnd = prng(3094)
  for (let j = 0, n = 0; j < 1080; j++)
    for (let i = 0; i < 630; i++) {
      const t = i * 0.43 + j * 0.25,
        v = i * 0.34 - j * 0.7
      const warp = grain(v * 0.016) * 75 + grain(t * 0.042 + v * 0.01) * 25 + grain(v * 0.1) * 10
      const dust =
        1 +
        grain(t * 0.018 + v * 0.01 + warp * 0.05) +
        grain(t * 0.047 - v * 0.07) * 0.56 +
        grain(v * 0.31 + warp * 0.82) * 0.33 +
        grain(t * 0.8 - v * 0.8) * 0.14
      const stream = Math.exp(-Math.abs(v + warp + 226) / 57) * dust
      const ridge = Math.exp(-Math.abs(v - warp - 72) / 42) * dust
      const clouds = (1 + grain(t * 0.02 - v * 0.01)) * (1 + grain(t * 0.013 + v * 0.021 + warp * 0.015))
      const grit = (rnd() - 0.5) * 5
      data.data[n++] = 2 + stream * 14 + ridge * 23 + clouds * 2 + grit
      data.data[n++] = 5 + stream * 18 + ridge * 14 + clouds * 4 + grit
      data.data[n++] = 10 + stream * 23 + ridge * 6 + clouds * 8 + grit
      data.data[n++] = 255
    }
  c.putImageData(data, 0, 0)
  gradient(c, 102, 481, 375, '#834b203b', '#61250800')
  gradient(c, 460, 918, 342, '#3654734f', '#17365800')
  return c.canvas
}
function ringShade(r) {
  if (r < 1.24 || r > 2.344) return 0
  const v =
    r < 1.53
      ? 0.11 + 0.24 * ramp(1.24, 1.53, r)
      : r < 1.94
        ? 0.78 + 0.15 * grain(r * 35)
        : r < 2.02
          ? 0.07
          : r < 2.267
            ? 0.63 - 0.23 * ramp(2.09, 2.265, r)
            : 0
  const grooves =
    0.23 * grain(115 * r) + 0.48 * grain(357 * r) + 0.3 * grain(800 * r) + 0.1 * grain(1954 * r)
  return clamp(
    v * (0.98 + grooves) * (1 - 0.95 * ramp(0.009, 0.001, Math.abs(r - 2.205))) +
      0.97 * ramp(0.005, 0.001, Math.abs(r - 2.326)),
  )
}
function sphere(eclipse) {
  const size = 570,
    W = 2600,
    H = 1252
  const c = surface(W, H),
    img = c.createImageData(W, H),
    d = img.data
  const rnd = prng(1235)
  const sin = eclipse ? 0.22 : 0.386,
    cos = Math.sqrt(1 - sin * sin)
  const Lx = eclipse ? -0.12 : -0.55,
    Ly = eclipse ? -0.62 : -0.81
  const Lz = Math.sqrt(1 - Lx * Lx - Ly * Ly) * (eclipse ? -1 : 1)
  const lightDotN = -cos * Ly + sin * Lz
  const rings = Float32Array.from({ length: 3400 }, (_, i) => ringShade(i / 1400))
  for (let j = 0, n = 0; j < H; j++)
    for (let i = 0; i < W; i++, n += 4) {
      const x = (i - W / 2) / size,
        y = (j - H / 2) / size
      const radial = x * x + y * y
      const equator = y / sin
      const ringRadius = Math.sqrt(x * x + equator * equator)
      const opacity = rings[Math.floor(ringRadius * 1400)] || 0
      const onPlanet = radial < 1
      let R = 0,
        G = 0,
        B = 0,
        A = 0
      if (onPlanet) {
        const z = Math.sqrt(1 - radial)
        const latitude = -cos * y + sin * z
        const sunlight = Lx * x + Ly * y + Lz * z
        const ray = -latitude / lightDotN
        let shadow = 0
        if (ray > 0) {
          const r = Math.sqrt(1 + ray * ray + 2 * sunlight * ray)
          shadow = (rings[Math.floor(r * 1400)] || 0) * ramp(1.24, 1.53, r)
        }
        const lat =
          latitude +
          0.004 * grain(x * 14 + latitude * 20) +
          0.0018 * grain(x * 64 - latitude * 17) +
          0.003 * grain(x * 2 + latitude * 13)
        const pattern =
          grain(lat * 7) * 0.36 +
          grain(lat * 25) * 0.28 +
          grain(lat * 68) * 0.13 +
          grain(lat * 191) * 0.12 +
          grain(lat * 521) * 0.12
        const turbulent = grain(lat * 935 + grain(x * 17 + lat * 32)) * 0.033 + (rnd() - 0.5) * 0.046
        const band = 0.13 * Math.cos(lat * 18) + 0.075 * Math.cos(lat * 58) + pattern + turbulent
        const ice =
          ramp(0.62, 0.98, Math.abs(lat)) * 0.67 + 0.5 * ramp(0.018, 0.005, Math.abs(lat - 0.49))
        const day = Math.pow(clamp(sunlight + 0.04), 0.68) * (1 - 0.86 * shadow)
        const rim = Math.pow(1 - z, 5) * (1.3 + sunlight)
        const night = 0.08 + 0.35 * (1 - z) * (1 - day)
        const spec = ramp(0.02, 0.93, sunlight) * (1 - z) * 0.45
        R = 6 + night * 15 + day * (244 + band * 89 - ice * 85) + rim * 139 + spec * 125
        G = 8 + night * 31 + day * (180 + band * 145 - ice * 33) + rim * 101 + spec * 128
        B = 15 + night * 48 + day * (118 + band * 162 + ice * 38) + rim * 72 + spec * 128
        A = 1
      }
      if (opacity > 0 && (!onPlanet || y > 0)) {
        const dot = Lx * x + Ly * y + Lz * equator * cos
        const closest = ringRadius * ringRadius - dot * dot
        const shadow = dot > 0 ? 1 : 0.065 + 0.935 * ramp(0.953, 1.028, closest)
        const dust = rnd() * 18 - 8
        const brightness = (0.59 + opacity * 0.6 + grain(ringRadius * 96) * 0.18) * shadow * (ringRadius > 1.98 ? 0.34 : 1)
        const alpha = clamp(opacity * 1.48)
        const hot = ramp(1.58, 1.99, ringRadius) * 0.34
        R = R * (1 - alpha) + (brightness * 236 + dust) * alpha
        G = G * (1 - alpha) + (brightness * (171 + hot * 100) + 4 + dust) * alpha
        B = B * (1 - alpha) + (brightness * (117 + hot * 168) + 13 + dust) * alpha
        if (!onPlanet) {
          R /= alpha
          G /= alpha
          B /= alpha
        }
        A = Math.max(A, alpha)
      }
      if (A) {
        d[n] = R
        d[n + 1] = G
        d[n + 2] = B
        d[n + 3] = A * 255
      }
    }
  c.putImageData(img, 0, 0)
  return c.canvas
}
function moon(c, x, y, r) {
  c.save()
  c.translate(x, y)
  c.scale(r, r)
  c.fillStyle = '#111827'
  c.beginPath()
  c.arc(0, 0, 1, 0, TAU)
  c.fill()
  c.clip()
  const g = c.createRadialGradient(0.45, 0.22, 0.4, 0.45, 0.22, 1.53)
  g.addColorStop(0, '#080b14')
  g.addColorStop(0.36, '#0a1322')
  g.addColorStop(0.58, '#764f37')
  g.addColorStop(0.88, '#e7c193')
  g.addColorStop(1, '#fff1d3')
  c.fillStyle = g
  c.fillRect(-1, -1, 2, 2)
  const rnd = prng(3)
  for (let i = 0; i < 190; i++) {
    c.fillStyle = 'rgba(8,12,17,' + rnd() * 0.15 + ')'
    c.beginPath()
    c.arc(rnd() * 2 - 1, rnd() * 2 - 1, 0.004 + rnd() * 0.074, 0, TAU)
    c.fill()
  }
  c.restore()
}
function stars() {
  const c = surface(1310, 2230),
    rnd = prng(4069)
  for (let i = 0; i < 4650; i++) {
    const x = rnd() * 1310,
      y = rnd() * 2230,
      r = rnd() ** 10 * 1.65 + 0.3
    c.globalAlpha = 0.3 + 0.68 * rnd()
    if (r > 1.88) gradient(c, x, y, r * 4, '#edf6ff6d', '#e4eeff00')
    c.fillStyle = i % 3 ? '#c4dbff' : '#ffe2b6'
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fill()
  }
  return c.canvas
}
function point(c, x, y, r) {
  c.save()
  c.globalCompositeOperation = 'lighter'
  gradient(c, x, y, r * 6, '#ff8f4238', '#c5370800')
  gradient(c, x, y, r, '#fff6c8', '#ff620000')
  c.translate(x, y)
  c.scale(1, 0.025)
  gradient(c, 0, 0, 4 * r, '#ffe2a9a6', '#ff9b3b00')
  c.restore()
}
function text(c, word, y, font, spacing, color) {
  c.font = font
  c.fillStyle = color
  c.textAlign = 'center'
  let w = 0
  const widths = [...word].map((l) => {
    const n = c.measureText(l).width
    w += n
    return n
  })
  let x = 540 - (w + spacing * (word.length - 1)) / 2
  for (let i = 0; i < word.length; i++) {
    c.fillText(word[i], x + widths[i] / 2, y)
    x += widths[i] + spacing
  }
}
let sky, field
const geometry = []
export function draw(c, t, eclipse) {
  sky ??= night()
  field ??= stars()
  const body = (geometry[Number(eclipse)] ??= sphere(eclipse))
  c.save()
  c.setTransform(1, 0, 0, 1, 0, 0)
  const p = t / 8
  const u = p * 0.58 + 0.42 * ramp(0, 1, p)
  c.drawImage(sky, -97 + 20 * u, -135, 1275, 2190)
  c.drawImage(field, -122 + 49 * u, -130 - 63 * u)
  const cx = eclipse ? 918 - 110 * u : 544 - 25 * u,
    cy = eclipse ? 540 - 72 * u : 1073 + 18 * u
  const radius = eclipse ? 830 - 123 * u : 440 + 56 * u
  const tilt = eclipse ? 0.49 - 0.125 * u : -0.5 + 0.066 * u
  const sx = cx + radius * Math.sin(tilt),
    sy = cy - radius * Math.cos(tilt)
  gradient(c, sx, sy, 470, '#ffa26155', '#c9491800')
  if (!eclipse) moon(c, 835 + 154 * u, 446 - 98 * u, 23 - 3 * u)
  c.save()
  c.translate(cx, cy)
  c.rotate(tilt)
  c.scale(radius / 570, radius / 570)
  c.drawImage(body, -body.width / 2, -body.height / 2)
  c.restore()
  if (!eclipse) {
    point(c, sx, sy, 34 + 8 * Math.cos(t * 0.65))
    moon(c, 124 + 278 * u, 1765 + 15 * u, 59 + 14 * u)
    text(c, 'SISTEMA SOLAR', 196 - 28 * u, '500 28px Arial', 11, '#eeb784')
    text(c, 'SATURNO', 357 - 25 * u, 'bold 151px Arial', 9 + 3 * u, '#fff6e8')
    c.fillStyle = '#e2b283'
    c.fillRect(489, 423 - 23 * u, 102, 3)
  } else {
    const k = tilt - 3.03
    point(c, cx + Math.cos(k) * radius, cy + Math.sin(k) * radius, 44)
    moon(c, 181 + 474 * u, 972 + 252 * u, 90 + 26 * u)
    text(c, 'SATURNO', 1507 - 26 * u, '500 28px Arial', 10, '#f3bd85')
    text(c, 'Luz e sombra', 1668 - 54 * u, 'italic 148px Georgia', 0, '#fff1d4')
  }
  c.restore()
}
