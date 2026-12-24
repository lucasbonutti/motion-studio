import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  AudioLines,
  AudioWaveform,
  Captions,
  Clapperboard,
  Magnet,
  MessageSquare,
  Music2,
  Plus,
  Repeat,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { bound, timestamp, waveform, type Channel, type Clip, type Transport } from './playback'
import { frameOf, type Note } from './Notes'
import type { Moment } from './photos'
import type { Phrase } from './Speech'

const gutter = 132
const maxWidth = 26000
export const maxZoom = 24
const pct = (f: number, total: number) => (100 * f) / total + '%'
const rulerSteps = [
  1 / 30,
  1 / 15,
  1 / 10,
  1 / 4,
  0.5,
  1,
  2,
  5,
  10,
  15,
  20,
  30,
  60,
  120,
  300,
  600,
  1200,
  1800,
  3600,
  7200,
  14400,
  21600,
]
const Ruler = memo(function Ruler({ width, total, fps }: { width: number; total: number; fps: number }) {
  const ratio = (width * fps) / total
  const size = rulerSteps.find((step) => step * ratio > 72 && step * fps >= 1) ?? 21600
  const count = Math.min(500, Math.ceil(total / fps / size))
  return (
    <div className="time-ruler" style={{ backgroundSize: (size * ratio) / 5 + 'px 5px' }}>
      {Array.from({ length: count }, (_, i) => {
        const f = Math.round(i * size * fps)
        if (i && width * (1 - f / total) < (size < 1 ? 58 : 36)) return null
        return (
          <span key={i} style={{ left: pct(f, total) }}>
            {timestamp(f, fps, size < 1)}
          </span>
        )
      })}
    </div>
  )
})

const Wave = memo(function Wave({
  src,
  width,
  color,
  part = 1,
}: {
  src: string
  width: number
  color: string
  part?: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [levels, set] = useState<Float32Array>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    waveform(src, controller.signal)
      .then((values) => {
        if (!controller.signal.aborted) set(values)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [src])
  useEffect(() => {
    if (!levels || !canvas.current) return
    const ctx = canvas.current.getContext('2d')!
    const w = canvas.current.width
    const h = canvas.current.height
    const amount = levels.length * part
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = color
    const step = Math.max(2, Math.round((w / width) * 2))
    for (let x = 0; x < w; x += step) {
      let max = 0.012
      const stop = Math.min(amount, Math.ceil(((x + step) * amount) / w))
      for (let i = Math.floor((x * amount) / w); i < stop; i++) max = Math.max(max, levels[i])
      const amp = Math.pow(Math.min(1, max), 0.7) * h
      ctx.fillRect(x, (h - amp) / 2, Math.max(1, step * 0.62), amp)
    }
  }, [width, levels, color, part])
  if (failed) return <span className="wave-note">Forma de onda indisponível</span>
  if (!levels) return <span className="wave-note">Lendo o áudio…</span>
  return <canvas ref={canvas} width={bound(Math.round(width * 2), 2, 15000)} height="64" />
})

const Strip = memo(function Strip({
  clips,
  shots,
  total,
  current,
  width,
  cell,
}: {
  shots: Moment[]
  clips: Clip[]
  total: number
  current: number
  width: number
  cell: number
}) {
  return (
    <>
      {clips.map((c, i) => {
        const images = shots.filter((s) => s.clip.index === c.index && s.image)
        const length = c.end - c.first
        const cells = bound(Math.ceil((width * length) / total / cell), 1, 160)
        return (
          <div
            key={c.index}
            data-scene={i}
            style={{ left: pct(c.first, total), width: pct(length, total) }}
            className={'scene-clip' + (current === i ? ' on' : '')}
          >
            <div className="clip-title">{c.title}</div>
            <div className="film-images">
              {images.length > 0 &&
                Array.from({ length: cells }, (_, j) => {
                  const at = c.first + ((j + 0.5) * length) / cells
                  const image = images.findLast((s) => s.frame <= at) ?? images[0]
                  return (
                    <img key={j} draggable={false} alt="" src={image.image} style={{ width: cell }} />
                  )
                })}
            </div>
          </div>
        )
      })}
    </>
  )
})

type Placed = Transport['tracks'][number]
// Clips that overlap go to another row, as in any editor.
function lanes(list: Placed[]) {
  const rows: Placed[][] = []
  for (const clip of [...list].sort((a, b) => a.start - b.start)) {
    const row = rows.find((r) => r.at(-1)!.start + r.at(-1)!.seconds <= clip.start + 0.001)
    if (row) row.push(clip)
    else rows.push([clip])
  }
  return rows
}
const kinds = {
  music: { name: 'Música', icon: <Music2 />, color: '#c3adff' },
  effect: { name: 'Efeitos', icon: <AudioWaveform />, color: '#f5b98d' },
} as const
type Row = {
  key: string
  kind: string
  name: string
  icon: ReactNode
  sound?: Channel
  body: ReactNode
}

export type View = { zoom: number; snap: boolean }
export function Timeline({
  shots,
  notes,
  selected,
  onNote,
  clips,
  current,
  t,
  demo,
  ratio,
  phrases,
  upload,
  view,
  change,
}: {
  shots: Moment[]
  notes: Note[]
  selected: string
  onNote: (n: Note) => void
  clips: Clip[]
  current: number
  t: Transport
  demo: boolean
  ratio: number
  phrases: Phrase[]
  upload: () => void
  view: View
  change: (view: Partial<View>) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const dragging = useRef<{ mode: string; start: number; resume: boolean } | null>(null)
  const anchor = useRef<{ part: number; px: number } | null>(null)
  const [base, measure] = useState(800)
  const [hover, aim] = useState<number | null>(null)
  const { zoom, snap } = view
  const width = Math.max(1, Math.min(maxWidth, base * zoom))
  const { frame, fps, total, last, pointIn, pointOut } = t
  const x = (frame / total) * width
  const marked = pointIn !== null || pointOut !== null
  const a = pointIn ?? 0
  const b = pointOut ?? last
  useLayoutEffect(() => {
    const el = scroller.current!
    const ro = new ResizeObserver(() => measure(Math.max(100, el.clientWidth - gutter - 14)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Zoom around the pointer, or around the playhead when it comes from a button.
  useLayoutEffect(() => {
    const el = scroller.current!
    const { part, px } = anchor.current ?? { part: frame / total, px: base / 2 }
    anchor.current = null
    el.scrollLeft = bound(part * width - px, 0, Math.max(0, width - base))
  }, [width, base])
  useEffect(() => {
    const el = scroller.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const px = e.clientX - el.getBoundingClientRect().left - gutter
      anchor.current = { part: (el.scrollLeft + px) / width, px }
      change({ zoom: bound(zoom * Math.exp(-e.deltaY / 180), 1, maxZoom) })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [width, zoom, change])
  useLayoutEffect(() => {
    const el = scroller.current!
    if (dragging.current) return
    if (x < el.scrollLeft || x > el.scrollLeft + base - 2) el.scrollLeft = Math.max(0, x - base * 0.15)
  }, [x, base])
  const magnets = useMemo(
    () => [
      ...clips.map((c) => c.first),
      ...phrases.map((p) => Math.ceil(p.start * fps - 1e-6)),
      ...notes.map((n) => frameOf(n, fps)),
      ...t.tracks.map((c) => Math.round(c.start * fps)),
      last,
    ],
    [clips, phrases, notes, fps, last, t.tracks.length],
  )
  const position = (e: PointerEvent, free = false) => {
    const rect = content.current!.getBoundingClientRect()
    const f = bound(Math.round(((e.clientX - rect.left) / rect.width) * total), 0, last)
    if (!snap || free || e.altKey) return f
    const near = magnets.reduce((best, m) => (Math.abs(m - f) < Math.abs(best - f) ? m : best), Infinity)
    return (Math.abs(near - f) * width) / total < 7 ? near : f
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || dragging.current) return
    const mode = (e.target as HTMLElement).dataset.marker ?? (e.shiftKey ? 'range' : 'position')
    const f = position(e)
    dragging.current = { mode, start: f, resume: t.playing && mode === 'position' }
    e.currentTarget.setPointerCapture(e.pointerId)
    t.pause()
    if (mode === 'position') t.seek(f)
    if (mode === 'range') {
      t.markIn(f)
      t.markOut(f)
    }
  }
  function move(e: PointerEvent) {
    const f = position(e)
    aim(f)
    const drag = dragging.current
    if (!drag) return
    if (drag.mode === 'range') {
      t.markIn(Math.min(drag.start, f))
      t.markOut(Math.max(drag.start, f))
      t.seek(f)
    }
    if (drag.mode === 'a') {
      const start = Math.min(b, f)
      t.markIn(start)
      t.seek(start)
    }
    if (drag.mode === 'b') {
      const end = Math.max(a, f)
      t.markOut(end)
      t.seek(end)
    }
    if (drag.mode === 'position') t.seek(f)
  }
  function stop() {
    if (dragging.current?.resume) t.start()
    if (dragging.current?.mode === 'range') t.repeat(true)
    dragging.current = null
    aim(null)
  }
  const rows: Row[] = [
    {
      key: 'notes',
      kind: 'notes',
      name: 'Notas',
      icon: <MessageSquare />,
      body: notes.map((n, i) => {
        const start = frameOf(n, fps)
        if (start >= total) return null
        const end = n.endFrame === null ? start : Math.min(total, Math.round((n.endFrame * fps) / n.fps))
        const label = timestamp(start, fps) + ', ' + n.text
        return (
          <button
            key={n.id}
            type="button"
            title={label}
            aria-label={label}
            className={'note-tick ' + n.status + (selected === n.id ? ' active' : '')}
            style={{ left: pct(start, total), width: end > start ? pct(end - start, total) : undefined }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onNote(n)}
          >
            {i + 1}
          </button>
        )
      }),
    },
  ]
  if (phrases.length)
    rows.push({
      key: 'speech',
      kind: 'speech',
      name: 'Falas',
      icon: <Captions />,
      body: phrases.map((p, i) => (
        <div
          key={i}
          className="speech-clip"
          title={p.text}
          style={{
            left: pct(p.start * fps, total),
            width: pct(Math.max(1, (Math.min(p.end, total / fps) - p.start) * fps), total),
          }}
        >
          {p.text}
        </div>
      )),
    })
  rows.push({
    key: 'scenes',
    kind: 'scenes',
    name: 'Cenas',
    icon: <Clapperboard />,
    body: (
      <Strip
        width={width}
        clips={clips}
        current={current}
        total={total}
        shots={shots}
        cell={Math.round(44 * ratio)}
      />
    ),
  })
  if (!demo || t.voice)
    rows.push({
      key: 'voice',
      kind: 'voice',
      name: t.embedded ? 'Áudio' : 'Narração',
      icon: <AudioLines />,
      sound: t.voice ? 'voice' : undefined,
      body: t.voice ? (
        <div className="sound-clip voice recorded">
          <Wave src={t.voice} key={t.voice} width={width} color="#8fdce6" />
        </div>
      ) : (
        <button className="voice-add" onPointerDown={(e) => e.stopPropagation()} onClick={upload}>
          <Plus size={13} />
          Adicionar narração
        </button>
      ),
    })
  for (const kind of ['music', 'effect'] as const)
    lanes(t.tracks.filter((c) => c.kind === kind)).forEach((lane, i) =>
      rows.push({
        key: kind + i,
        kind,
        name: i ? '' : kinds[kind].name,
        icon: i ? null : kinds[kind].icon,
        sound: i ? undefined : kind,
        body: lane.map((c) => {
          const seconds = Math.min(c.seconds, total / fps - c.start)
          if (seconds <= 0) return null
          return (
            <div
              key={c.id}
              className={'sound-clip ' + kind}
              title={c.title + ', volume ' + Math.round(c.volume * 100) + '%'}
              style={{ left: pct(c.start * fps, total), width: pct(seconds * fps, total) }}
            >
              <span className="clip-title">
                {c.title}
                <small>{Math.round(c.volume * 100)}%</small>
              </span>
              <Wave
                src={c.url}
                width={(width * seconds * fps) / total}
                color={kinds[kind].color}
                part={c.natural ? Math.min(1, seconds / c.natural) : 1}
              />
            </div>
          )
        }),
      }),
    )
  return (
    <div className="timeline">
      <div className="tl-tools">
        <button
          aria-label="Marcar entrada"
          title="Marcar entrada (I)"
          onClick={t.setIn}
          aria-pressed={pointIn !== null}
        >
          Entrada
        </button>
        <button
          aria-label="Marcar saída"
          title="Marcar saída (O)"
          onClick={t.setOut}
          aria-pressed={pointOut !== null}
        >
          Saída
        </button>
        <button
          aria-pressed={t.loop}
          aria-label="Repetir"
          title={marked ? 'Repetir o trecho (L)' : 'Repetir o vídeo (L)'}
          onClick={t.toggleLoop}
        >
          <Repeat size={14} />
          Repetir
        </button>
        {marked && (
          <button
            className="range-result"
            aria-label="Limpar intervalo"
            title="Limpar intervalo (X)"
            onClick={t.clear}
          >
            {timestamp(a, fps)} a {timestamp(b, fps)}
            <X size={13} />
          </button>
        )}
        <span className="spacer" />
        <button
          aria-label="Ímã"
          title="Ímã: gruda em cortes, falas e notas (S)"
          aria-pressed={snap}
          onClick={() => change({ snap: !snap })}
        >
          <Magnet size={14} />
        </button>
        <button
          onClick={() => change({ zoom: Math.max(1, zoom / 1.6) })}
          aria-label="Reduzir timeline"
          title="Reduzir (−)"
          disabled={zoom <= 1}
        >
          <ZoomOut size={14} />
        </button>
        <input
          type="range"
          aria-label="Zoom da timeline"
          min="0"
          max="1"
          step=".01"
          value={Math.log(zoom) / Math.log(maxZoom)}
          onChange={(e) => change({ zoom: Math.pow(maxZoom, Number(e.target.value)) })}
        />
        <button
          onClick={() => change({ zoom: Math.min(maxZoom, zoom * 1.6) })}
          aria-label="Ampliar timeline"
          title="Ampliar (+)"
          disabled={zoom >= maxZoom}
        >
          <ZoomIn size={14} />
        </button>
        <button
          title="Ver o vídeo inteiro (0)"
          onClick={() => change({ zoom: 1 })}
          disabled={zoom === 1}
        >
          Tudo
        </button>
      </div>
      <div className="tl-scroll" ref={scroller}>
        <div className="tl-canvas" style={{ width: gutter + width + 14 }}>
          <div className="tl-labels" style={{ width: gutter }}>
            <div className="ruler-title" />
            {rows.map((row) => (
              <div className={'tl-label row-' + row.kind} key={row.key}>
                {row.icon}
                <span>{row.name}</span>
                {row.sound && (
                  <>
                    <button
                      className="solo"
                      aria-label={'Ouvir só ' + row.name.toLowerCase()}
                      title="Ouvir só esta faixa na prévia"
                      aria-pressed={t.solo === row.sound}
                      onClick={() => t.toggleSolo(row.sound!)}
                    >
                      S
                    </button>
                    <button
                      aria-label={
                        (t.off[row.sound] ? 'Ativar ' : 'Silenciar ') +
                        (row.sound === 'voice' && t.embedded ? 'MP4' : row.name.toLowerCase())
                      }
                      title="Silenciar na prévia. A exportação não muda."
                      aria-pressed={!!t.off[row.sound]}
                      onClick={() => t.toggleTrack(row.sound!)}
                    >
                      {t.heard(row.sound) ? <Volume2 /> : <VolumeX />}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          <div
            className="track-content"
            tabIndex={0}
            ref={content}
            style={{ width }}
            role="slider"
            aria-label="Posição na timeline"
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={frame}
            aria-valuetext={timestamp(frame, fps)}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerLeave={() => aim(null)}
            onPointerUp={stop}
            onPointerCancel={stop}
            onLostPointerCapture={stop}
            onDoubleClick={(e) => {
              const index = (e.target as Element).closest<HTMLElement>('[data-scene]')?.dataset.scene
              const scene = index && clips[Number(index)]
              if (!scene) return
              t.markIn(scene.first)
              t.markOut(scene.end - 1)
              t.repeat(true)
              t.seek(scene.first)
            }}
          >
            <Ruler width={width} fps={fps} total={total} />
            {rows.map((row) => (
              <div className={'tl-row row-' + row.kind} key={row.key}>
                {row.body}
              </div>
            ))}
            {marked && (
              <div className="interval" style={{ left: pct(a, total), width: pct(b - a + 1, total) }}>
                <i data-marker="a" />
                <i data-marker="b" />
              </div>
            )}
            {hover !== null && !dragging.current && (
              <div className="hair" style={{ left: pct(hover, total) }}>
                <b>{timestamp(hover, fps)}</b>
              </div>
            )}
            <div className="playhead" style={{ left: pct(frame, total) }} />
          </div>
        </div>
      </div>
    </div>
  )
}
