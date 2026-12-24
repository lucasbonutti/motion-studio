// Runs inside the editor's isolated, fixed-resolution viewing surface.
;(() => {
  const report = (type, fields = {}) => parent.postMessage({ studio: type, ...fields }, '*')
  const fail = (err) =>
    report('error', { message: String(err?.message || err || 'Erro na cena').slice(0, 500) })
  let render,
    busy = false,
    next,
    initialized = false,
    needStill = false
  function thumbnail() {
    if (!needStill) return
    needStill = false
    try {
      const node = document.querySelector('canvas,video,img')
      if (!node) return
      const c = document.createElement('canvas')
      const ratio =
        (node.videoWidth || node.naturalWidth || node.width) /
        (node.videoHeight || node.naturalHeight || node.height)
      if (!(ratio > 0 && ratio < 20)) return
      c.width = Math.round(192 * Math.min(1, ratio))
      c.height = Math.round(192 / Math.max(1, ratio))
      c.getContext('2d').drawImage(node, 0, 0, c.width, c.height)
      report('still', { image: c.toDataURL('image/jpeg', 0.8) })
    } catch {
      /* A tainted or unusual surface can still play normally. */
    }
  }
  // The director's markup stays in the parent, outside the scene and its export.
  // A scene may optionally describe objects that the DOM cannot see (Canvas/WebGL).
  let moduleHitTest, drawn, pendingPick, pendingCapture
  const clip = (n) => Math.min(1, Math.max(0, n))
  function selectorFor(node) {
    const path = []
    for (let el = node; el && el !== document.body; el = el.parentElement) {
      const name = CSS.escape(el.localName)
      if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) {
        path.unshift('#' + CSS.escape(el.id))
        break
      }
      let index = 1
      for (let sibling = el.previousElementSibling; sibling; sibling = sibling.previousElementSibling)
        if (sibling.localName === el.localName) index++
      path.unshift(name + ':nth-of-type(' + index + ')')
    }
    return path.join(' > ')
  }
  // Thirty loose stars are one drawing for the director. Their parent stands for all of them.
  const plain = (el) =>
    !el.id &&
    !el.classList.length &&
    !el.hasAttribute('data-motion-label') &&
    !el.hasAttribute('aria-label') &&
    (el.children.length > 0 || !el.textContent?.trim())
  function loose(el) {
    if (!plain(el) || !el.parentElement || el.parentElement === document.body) return false
    let same = 0
    for (const other of el.parentElement.children)
      if (other.localName === el.localName && plain(other) && ++same > 4) return true
    return false
  }
  function bounds(r, label, selector) {
    if (!r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return null
    const box = [
      r.x / innerWidth,
      r.y / innerHeight,
      (r.x + r.width) / innerWidth,
      (r.y + r.height) / innerHeight,
    ].map(clip)
    if (box[2] <= box[0] || box[3] <= box[1]) return null
    return {
      box,
      label: typeof label === 'string' ? label.slice(0, 200) : '',
      selector: typeof selector === 'string' ? selector.slice(0, 4096) : '',
    }
  }
  async function pick(request, instant) {
    const x = Math.min(request.x * innerWidth, innerWidth - 0.01)
    const y = Math.min(request.y * innerHeight, innerHeight - 0.01)
    const test = moduleHitTest || window.motionHitTest
    if (typeof test === 'function') {
      try {
        const hit = await test({ ...instant, x, y })
        const region = bounds(hit, hit?.label, hit?.selector)
        if (region) return region
      } catch {
        // A faulty optional hook must never break drawing or prevent a point annotation.
      }
    }
    let el = document.elementFromPoint(x, y)
    while (el && loose(el)) el = el.parentElement
    if (!el || el === document.body || el === document.documentElement) return {}
    const r = el.getBoundingClientRect()
    const large = r.width >= innerWidth * 0.98 && r.height >= innerHeight * 0.98
    const surface = { canvas: 'no canvas', video: 'no vídeo', img: 'na imagem', svg: 'no SVG' }[
      el.localName
    ]
    if (large && surface) return { label: 'Ponto ' + surface }
    const selector = selectorFor(el)
    const label =
      el.getAttribute('data-motion-label') ||
      el.getAttribute('aria-label') ||
      el.getAttribute('alt') ||
      el.getAttribute('title') ||
      el.id ||
      el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 80) ||
      el.localName
    // A stroked SVG line can have a zero-width or zero-height geometric box.
    return (
      bounds(
        { x: r.x, y: r.y, width: Math.max(1, r.width), height: Math.max(1, r.height) },
        label,
        selector,
      ) || {}
    )
  }
  // A plain outline of what is on screen, for the layer list. Canvas and video have no DOM inside.
  function layers() {
    const list = []
    const visit = (el, depth) => {
      for (const child of el.children) {
        if (list.length >= 300) return
        if (/^(script|style|link|meta|template|defs|title|br)$/i.test(child.localName)) continue
        if (loose(child)) continue
        const css = getComputedStyle(child)
        if (css.display === 'none' || css.visibility === 'hidden' || Number(css.opacity) < 0.01) continue
        const r = child.getBoundingClientRect()
        const region = bounds(
          { x: r.x, y: r.y, width: Math.max(1, r.width), height: Math.max(1, r.height) },
          child.getAttribute('data-motion-label') ||
            child.getAttribute('aria-label') ||
            child.id ||
            (!child.children.length && child.textContent?.trim().replace(/\s+/g, ' ').slice(0, 60)) ||
            [...child.classList][0] ||
            child.localName,
          selectorFor(child),
        )
        if (region) list.push({ ...region, tag: child.localName, depth: Math.min(depth, 12) })
        visit(child, region ? depth + 1 : depth)
      }
    }
    visit(document.body, 0)
    return list
  }
  async function capture(instant) {
    // Skip complex HTML where a photo of the first layer could misrepresent the scene.
    const layers = document.querySelectorAll('canvas,video,img')
    if (layers.length !== 1) return
    const node = layers[0]
    const r = node.getBoundingClientRect()
    if (
      Math.abs(r.x) > 1 ||
      Math.abs(r.y) > 1 ||
      Math.abs(r.width - innerWidth) > 1 ||
      Math.abs(r.height - innerHeight) > 1
    )
      return
    if (node instanceof HTMLVideoElement && (node.seeking || node.readyState < 2)) {
      await new Promise((resolve) => {
        const done = () => {
          if (node.seeking || node.readyState < 2) return
          finish()
        }
        const finish = () => {
          clearTimeout(timer)
          node.removeEventListener('seeked', done)
          node.removeEventListener('loadeddata', done)
          resolve()
        }
        const timer = setTimeout(finish, 2500)
        node.addEventListener('seeked', done)
        node.addEventListener('loadeddata', done)
      })
      if (node.seeking || node.readyState < 2 || drawn !== instant || busy) return
    }
    const c = document.createElement('canvas')
    const scale = Math.min(1, 864 / Math.max(innerWidth, innerHeight))
    c.width = Math.round(innerWidth * scale)
    c.height = Math.round(innerHeight * scale)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#050507'
    ctx.fillRect(0, 0, c.width, c.height)
    let w = c.width,
      h = c.height
    const fit = getComputedStyle(node).objectFit
    if (fit === 'contain' || fit === 'cover') {
      const rawW = node.videoWidth || node.naturalWidth || node.width
      const rawH = node.videoHeight || node.naturalHeight || node.height
      const factor = (fit === 'contain' ? Math.min : Math.max)(w / rawW, h / rawH)
      w = rawW * factor
      h = rawH * factor
    }
    ctx.drawImage(node, (c.width - w) / 2, (c.height - h) / 2, w, h)
    return c.toDataURL('image/jpeg', 0.85)
  }
  function inspect() {
    if (busy || !drawn || drawn.playing) return
    const instant = drawn
    if (pendingPick?.frame === instant.frame) {
      const request = pendingPick
      pendingPick = null
      void pick(request, instant)
        .catch(() => ({}))
        .then((result) => {
          if (drawn === instant && !busy)
            report('picked', { id: request.id, frame: instant.frame, ...result })
        })
    }
    if (pendingCapture?.frame === instant.frame) {
      const request = pendingCapture
      pendingCapture = null
      void capture(instant)
        .catch(() => null)
        .then((image) => {
          if (image && drawn === instant && !busy)
            report('captured', { id: request.id, frame: instant.frame, image })
        })
    }
  }
  const htmlBase =
    'html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}*{box-sizing:border-box}'
  const videoFrame = (v, instant) => {
    const target = Math.max(0, Math.min(instant.time, v.duration - 0.001))
    if (!Number.isFinite(target)) return
    if (instant.playing && target < v.duration - 0.01) {
      if (Math.abs(target - v.currentTime) > 0.085 || v.paused) v.currentTime = target
      v.playbackRate = instant.rate
      if (v.paused)
        void v.play().catch((e) => {
          if (e.name !== 'AbortError') fail(e)
        })
    } else {
      v.pause()
      if (Math.abs(target - v.currentTime) > 0.0001) v.currentTime = target
    }
  }
  async function mount({ src, kind, width, height }) {
    const base = document.createElement('base')
    base.href = src
    document.head.append(base)
    const style = document.createElement('style')
    style.textContent = htmlBase
    document.head.append(style)
    if (kind === 'html') {
      const response = await fetch(src, { credentials: 'omit' })
      if (!response.ok) throw Error('Não foi possível abrir o HTML desta cena.')
      const html = await response.text()
      // The author keeps a normal HTML file, including inline scripts and module imports.
      // Reinstall the frame listener after document.open clears the old one.
      document.open()
      install()
      const ready = new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
      const boilerplate = base.outerHTML + style.outerHTML
      const hasHead = /<head(?:\s[^>]*)?>/i
      document.write(
        hasHead.test(html)
          ? html.replace(hasHead, (tag) => tag + boilerplate)
          : '<!DOCTYPE html>' + boilerplate + html.replace(/<!doctype[^>]*>/i, ''),
      )
      document.close()
      await ready
      await document.fonts.ready
      return async (tick) => {
        if (window.renderFrame) await window.renderFrame(tick)
        window.dispatchEvent(new CustomEvent('motion:frame', { detail: tick }))
        document.documentElement.style.setProperty('--time', String(tick.time))
        if (!window.renderFrame) {
          for (const anim of document.getAnimations()) {
            anim.pause()
            anim.currentTime = tick.time * 1000
          }
          for (const video of document.querySelectorAll('video')) {
            video.muted = true
            videoFrame(video, tick)
          }
        }
      }
    }
    const node = document.createElement(
      kind === 'module' ? 'canvas' : kind === 'video' ? 'video' : 'img',
    )
    node.width = width
    node.height = height
    node.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain'
    document.body.append(node)
    if (kind === 'module') {
      const author = await import(src)
      moduleHitTest = author.hitTest
      const draw = author.default ?? author.renderFrame
      if (typeof draw !== 'function')
        throw Error('O módulo deve exportar uma função default ou renderFrame.')
      // Choose the context lazily so the same canvas can also host WebGL.
      return (instant) =>
        draw({
          ...instant,
          canvas: node,
          get ctx() {
            return node.getContext('2d')
          },
        })
    }
    if (kind === 'video') {
      node.playsInline = true
      node.muted = true
      node.preload = 'auto'
      await new Promise((resolve, reject) => {
        node.onloadeddata = resolve
        node.onerror = () =>
          reject(Error('O navegador não conseguiu decodificar este vídeo. Tente uma prévia H.264.'))
        node.crossOrigin = 'anonymous'
        node.src = src
      })
      return (instant) => videoFrame(node, instant)
    }
    node.crossOrigin = 'anonymous'
    node.src = src
    await node.decode()
    return () => {}
  }
  async function flush() {
    if (!render || busy) return
    busy = true
    try {
      while (next) {
        const instant = next
        next = null
        await render(instant)
        drawn = instant
        thumbnail()
        report('drawn', { frame: instant.frame })
      }
    } catch (e) {
      render = null
      fail(e)
    } finally {
      busy = false
      if (render) inspect()
    }
  }
  async function receive(event) {
    if (event.source !== parent) return
    const data = event.data
    if (data?.studio === 'init' && !initialized) {
      initialized = true
      needStill = data.still
      try {
        const url = new URL(data.src)
        if (url.origin !== event.origin || !url.pathname.startsWith('/api/preview/'))
          throw Error('Origem da cena inválida.')
        next = data.tick
        render = await mount(data)
        await flush()
      } catch (e) {
        fail(e)
      }
    } else if (data?.studio === 'draw') {
      next = data.tick
      await flush()
    } else if (data?.studio === 'layers') {
      if (drawn && !busy) report('layers', { id: data.id, layers: layers() })
    } else if (data?.studio === 'pick' || data?.studio === 'capture') {
      if (data.studio === 'pick') pendingPick = data
      else pendingCapture = data
      inspect()
    }
  }
  function install() {
    addEventListener('message', receive)
    addEventListener('error', (e) => fail(e.error || e.message))
    addEventListener('unhandledrejection', (e) => fail(e.reason))
  }
  install()
  report('boot')
})()
