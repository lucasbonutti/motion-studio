import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { bound } from './playback'

type Point = [number, number]
export type Mark = {
  kind: 'pin' | 'circle' | 'arrow' | 'pen' | 'element'
  points: Point[]
  label?: string
  selector?: string
}
export type Tool = Mark['kind']
export type Inspection = {
  tool: Tool | null
  mark: Mark | null
  onMark: (mark: Mark | null) => void
  onImage: (jpeg: string) => void
  capture: number
  hint?: Mark | null
}
const clamp = (value: number) => bound(value, 0, 1)
const clean = (input: unknown, limit: number) =>
  typeof input === 'string' ? input.replace(/\0/g, '').trim().slice(0, limit) : ''

// A fresh chat can open the JPEG directly. The annotation is composited only on
// this copy, in the original capture's coordinate system, regardless of player zoom.
export async function markedFrame(src: string, mark: Mark) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  const width = (canvas.width = image.naturalWidth)
  const height = (canvas.height = image.naturalHeight)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0)
  const points = mark.points.map(([a, b]) => [a * width, b * height])
  const [x, y] = points[0]
  const [u, v] = points[1] ?? points[0]
  const size = Math.max(1, Math.min(width, height) / 360)
  const path = new Path2D()
  if (mark.kind === 'pin') {
    path.arc(x, y, 11 * size, 0, 2 * Math.PI)
    path.moveTo(x, y)
    path.lineTo(x, y)
  } else if (mark.kind === 'element') {
    path.rect(x, y, u - x, v - y)
  } else if (mark.kind === 'circle') {
    path.ellipse((x + u) / 2, (y + v) / 2, Math.abs(x - u) / 2, Math.abs(y - v) / 2, 0, 0, 2 * Math.PI)
  } else {
    path.moveTo(x, y)
    for (const [a, b] of points.slice(1)) path.lineTo(a, b)
    if (mark.kind === 'arrow') {
      const angle = Math.atan2(v - y, u - x)
      const len = Math.min(Math.hypot(u - x, v - y) * 0.45, 16 * size)
      for (const offset of [-0.55, 0.55]) {
        path.moveTo(u, v)
        path.lineTo(u - len * Math.cos(angle + offset), v - len * Math.sin(angle + offset))
      }
    }
  }
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.strokeStyle = '#14121c'
  ctx.lineWidth = 5.5 * size
  ctx.stroke(path)
  ctx.strokeStyle = '#ffd43b'
  ctx.lineWidth = 3 * size
  ctx.stroke(path)
  return canvas.toDataURL('image/jpeg', 0.93)
}

// Positions refer to the composition. Stroke widths and arrowheads stay in screen pixels,
// including on a different zoom level or a previous version's thumbnail.
export function MarkGraphic({ mark, hover = false }: { mark: Mark; hover?: boolean }) {
  const ref = useRef<SVGSVGElement>(null)
  const [[w, h], resize] = useState([0, 0])
  useLayoutEffect(() => {
    const svg = ref.current!
    const measure = () => resize([svg.clientWidth, svg.clientHeight])
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])
  const pixels = mark.points.map(([a, b]) => [a * w, b * h])
  const [x, y] = pixels[0]
  const [u, v] = pixels[1] ?? pixels[0]
  const size = bound(Math.min(w, h) / 170, 0.7, 1)
  const left = Math.min(x, u),
    top = Math.min(y, v)
  const width = Math.abs(u - x),
    height = Math.abs(v - y)
  function geometry() {
    switch (mark.kind) {
      case 'pin':
        return (
          <>
            <circle cx={x} cy={y} r={10 * size} />
            <circle cx={x} cy={y} r={2 * size} fill="currentColor" />
          </>
        )
      case 'circle':
        return <ellipse cx={(x + u) / 2} cy={(y + v) / 2} rx={width / 2} ry={height / 2} />
      case 'element':
        return (
          <rect
            x={left}
            y={top}
            width={width}
            height={height}
            rx={2}
            fill="currentColor"
            fillOpacity=".09"
          />
        )
      case 'arrow': {
        const angle = Math.atan2(v - y, u - x)
        const len = Math.min(Math.hypot(u - x, v - y) * 0.45, 14 * size)
        const tip = (offset: number) =>
          [u - len * Math.cos(angle + offset), v - len * Math.sin(angle + offset)].join()
        return <path d={`M${x},${y}L${u},${v} M${tip(-0.55)} L${u},${v} L${tip(0.55)}`} />
      }
      case 'pen':
        return <polyline points={pixels.join(' ')} />
    }
  }
  const shape = geometry()
  const weight = (mark.kind === 'element' ? 2 : 3) * size
  return (
    <svg
      ref={ref}
      className="mark-graphic"
      data-kind={mark.kind}
      data-hover={hover}
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g stroke="#14121c" strokeOpacity=".88" strokeWidth={weight + size * 2.5}>
        {shape}
      </g>
      <g stroke="currentColor" strokeWidth={weight}>
        {shape}
      </g>
    </svg>
  )
}

function coordinate(e: PointerEvent<HTMLDivElement>): Point {
  const rect = e.currentTarget.getBoundingClientRect()
  return [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)]
}

// Only accept a bounded, passive description of the shape from the opaque scene.
// In particular a returned selector is a hint for the author, never a query on the editor.
function selected(data: Record<string, unknown>, point: Point): Mark {
  const label = clean(data.label, 200).replace(/\s+/g, ' ')
  const box = data.box
  if (Array.isArray(box) && box.length === 4 && box.every(Number.isFinite)) {
    const [a, b, c, d] = box.map(clamp)
    if (c > a && d > b) {
      const selector = clean(data.selector, 4096)
      return {
        kind: 'element',
        points: [
          [a, b],
          [c, d],
        ],
        label: label || 'Elemento',
        ...(selector && { selector }),
      }
    }
  }
  return { kind: 'pin', points: [point], label: label || 'Ponto no quadro' }
}

type Drag = { id: number; kind: 'circle' | 'pen' | 'arrow'; points: Point[] }
function extend(drag: Drag, p: Point, el: HTMLElement): Mark {
  const pts = drag.points
  if (drag.kind === 'pen') {
    const [a, b] = pts[pts.length - 1]
    if (Math.hypot((p[0] - a) * el.clientWidth, (p[1] - b) * el.clientHeight) >= 1.5) {
      if (pts.length === 4096) drag.points = pts.filter((_, i) => i % 2 === 0)
      drag.points.push(p)
    }
    return { kind: drag.kind, points: drag.points.slice() }
  }
  return { kind: drag.kind, points: [pts[0], p] }
}

export function AnnotationLayer({ inspection, frame }: { inspection: Inspection; frame: number }) {
  const { tool, mark, capture, hint } = inspection
  const current = useRef(inspection)
  current.current = inspection
  const layer = useRef<HTMLDivElement>(null)
  const [draft, draw] = useState<Mark | null>(null)
  const [hover, highlight] = useState<Mark | null>(null)
  const drag = useRef<Drag | null>(null)
  const inspect = useRef<(point: Point | null, commit: boolean) => void>(() => {})

  // The parent keys the layer by scene revision and frame. Don't use the preloaded
  // neighbours, or the previous revision kept onscreen during a reload.
  useLayoutEffect(() => {
    if (!(capture > 0)) return
    const viewer =
      layer.current?.parentElement?.querySelector<HTMLIFrameElement>('iframe.active')?.contentWindow
    if (!viewer) return
    const id = crypto.randomUUID()
    function receive(e: MessageEvent) {
      if (
        e.origin !== 'null' ||
        e.source !== viewer ||
        e.data?.studio !== 'captured' ||
        e.data.id !== id ||
        e.data.frame !== frame
      )
        return
      removeEventListener('message', receive)
      const jpeg = e.data.image
      if (
        typeof jpeg === 'string' &&
        jpeg.length < 1500000 &&
        jpeg.startsWith('data:image/jpeg;base64,')
      )
        current.current.onImage(jpeg)
    }
    addEventListener('message', receive)
    viewer.postMessage({ studio: 'capture', id, frame }, '*')
    return () => removeEventListener('message', receive)
  }, [capture, frame])

  useLayoutEffect(() => {
    drag.current = null
    draw(null)
    highlight(null)
    if (tool !== 'element') return
    const viewer =
      layer.current?.parentElement?.querySelector<HTMLIFrameElement>('iframe.active')?.contentWindow
    if (!viewer) return
    let latest = '',
      pending = false,
      raf = 0,
      timeout = 0,
      position: Point | null = null
    function receive(e: MessageEvent) {
      if (
        e.origin !== 'null' ||
        e.source !== viewer ||
        e.data?.studio !== 'picked' ||
        !latest ||
        e.data.id !== latest ||
        e.data.frame !== frame ||
        !position
      )
        return
      clearTimeout(timeout)
      latest = ''
      const result = selected(e.data, position)
      if (pending) {
        pending = false
        highlight(null)
        current.current.onMark(result)
      } else highlight(result.kind === 'element' ? result : null)
    }
    addEventListener('message', receive)
    inspect.current = (p, commit) => {
      if (pending && !commit) return
      cancelAnimationFrame(raf)
      clearTimeout(timeout)
      position = p
      latest = ''
      if (!p) return highlight(null)
      const send = () => {
        latest = crypto.randomUUID()
        viewer.postMessage({ studio: 'pick', id: latest, frame, x: p[0], y: p[1] }, '*')
      }
      if (commit) {
        pending = true
        send()
        timeout = window.setTimeout(() => {
          latest = ''
          pending = false
          highlight(null)
          current.current.onMark(selected({}, p))
        }, 850)
      } else raf = requestAnimationFrame(send)
    }
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timeout)
      removeEventListener('message', receive)
      inspect.current = () => {}
    }
  }, [tool, frame])

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!tool || !e.isPrimary || e.button !== 0) return
    e.preventDefault()
    const p = coordinate(e)
    if (tool === 'element') return inspect.current(p, true)
    if (tool === 'pin') return current.current.onMark({ kind: 'pin', points: [p] })
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { kind: tool, id: e.pointerId, points: [p] }
    draw({ kind: tool, points: [p, p] })
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return
    if (tool === 'element') return inspect.current(coordinate(e), false)
    if (drag.current?.id === e.pointerId) draw(extend(drag.current, coordinate(e), e.currentTarget))
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current
    if (!gesture || gesture.id !== e.pointerId) return
    const el = e.currentTarget,
      p = coordinate(e)
    const result = extend(gesture, p, el)
    const [x, y] = gesture.points[0]
    drag.current = null
    draw(null)
    if (
      gesture.kind === 'circle' &&
      (Math.abs(p[0] - x) * el.clientWidth < 3 || Math.abs(p[1] - y) * el.clientHeight < 3)
    ) {
      const rx = 22 / el.clientWidth,
        ry = 22 / el.clientHeight
      result.points = [
        [clamp(x - rx), clamp(y - ry)],
        [clamp(x + rx), clamp(y + ry)],
      ]
    } else if (
      result.points.length < 2 ||
      (gesture.kind === 'arrow' &&
        Math.hypot((p[0] - x) * el.clientWidth, (p[1] - y) * el.clientHeight) < 4)
    ) {
      return current.current.onMark({ kind: 'pin', points: [p] })
    }
    current.current.onMark(result)
  }
  const active = draft || mark
  return (
    <div
      ref={layer}
      className="annotation-layer"
      data-tool={tool || undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerLeave={() => inspect.current(null, false)}
      onLostPointerCapture={(e) => {
        if (drag.current?.id === e.pointerId) {
          drag.current = null
          draw(null)
        }
      }}
    >
      {active && <MarkGraphic mark={active} />}
      {(hover || hint) && <MarkGraphic mark={(hover || hint)!} hover />}
    </div>
  )
}
