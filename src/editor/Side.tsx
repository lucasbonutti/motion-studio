import { useEffect, useState } from 'react'
import {
  Braces,
  FileAudio,
  FileCode2,
  FileImage,
  FileVideo,
  Layers2,
  MousePointerClick,
  type LucideIcon,
} from 'lucide-react'
import { Path } from '../ui'
import { timestamp, type Clip, type Manifest, type Transport } from './playback'
import { frameOf, type Reviews } from './Notes'
import type { Moment } from './photos'
import type { Mark } from './AnnotationLayer'

export function ScenesPanel({
  items,
  shots,
  current,
  t,
  r,
  ratio,
}: {
  items: Clip[]
  shots: Moment[]
  current: number
  t: Transport
  r: Reviews
  ratio: number
}) {
  return (
    <div className="dock-body">
      <div className="dock-scroll">
        {!items.length && (
          <div className="dock-empty">
            <b>Sem cenas ainda</b>
            <p>Elas aparecem aqui assim que o agente salvar a prévia.</p>
          </div>
        )}
        {items.map((c, i) => {
          const image = (
            shots.find((s) => s.clip.index === c.index && s.frame > c.first) ??
            shots.find((s) => s.clip.index === c.index)
          )?.image
          const open = r.notes.filter((n) => {
            const f = frameOf(n, t.fps)
            return n.status !== 'approved' && f >= c.first && f < c.end
          }).length
          return (
            <button
              key={c.index}
              className="scene-row scene"
              data-scene-index={i}
              data-active={current === i}
              onClick={(e) => {
                t.jump(c.first)
                e.currentTarget.blur()
              }}
            >
              <span className="scene-thumb" style={{ aspectRatio: ratio }}>
                {image && <img src={image} alt="" draggable={false} />}
              </span>
              <span className="scene-text">
                <b>{c.title}</b>
                <small>
                  {timestamp(c.first, t.fps, false)},{' '}
                  {((c.end - c.first) / t.fps).toFixed(1).replace('.', ',')} s
                </small>
                <small title={c.src}>{c.src}</small>
              </span>
              {!!open && (
                <span className="count" title={open + (open === 1 ? ' nota aberta' : ' notas abertas')}>
                  {open}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const kinds: [RegExp, LucideIcon][] = [
  [/\.(mp4|mov|webm|m4v)$/i, FileVideo],
  [/\.(wav|mp3|m4a|ogg|opus|flac|aac)$/i, FileAudio],
  [/\.(png|jpe?g|webp|avif|gif|svg|bmp)$/i, FileImage],
  [/\.(json)$/i, Braces],
]
const weight = (n: number) =>
  n < 1000
    ? n + ' B'
    : n < 1e6
      ? Math.round(n / 1000) + ' KB'
      : (n / 1e6).toFixed(1).replace('.', ',') + ' MB'
export function FilesPanel({
  m,
  path,
  voice,
  upload,
}: {
  m?: Manifest
  path: string
  voice: boolean
  upload?: () => void
}) {
  const used = new Set([
    ...(m?.scenes.map((s) => s.src) ?? []),
    ...(m?.tracks.map((s) => s.src) ?? []),
    m?.narration,
  ])
  return (
    <div className="dock-body">
      <div className="dock-scroll files">
        {m?.files.map((f) => {
          const Icon = kinds.find(([test]) => test.test(f.path))?.[1] ?? FileCode2
          return (
            <div className="file-row" key={f.path} data-used={used.has(f.path)} title={f.path}>
              <Icon size={14} />
              <span>{f.path}</span>
              <small>{weight(f.size)}</small>
            </div>
          )
        })}
        {!m?.files.length && (
          <div className="dock-empty">
            <b>Pasta vazia</b>
            <p>O agente salva a prévia nesta pasta e o editor atualiza sozinho.</p>
          </div>
        )}
      </div>
      <div className="dock-foot">
        {!voice && upload && (
          <button className="btn" onClick={upload}>
            Adicionar narração
          </button>
        )}
        <Path path={path} />
      </div>
    </div>
  )
}

type Layer = { label: string; selector: string; tag: string; depth: number; box: number[] }
const percent = (n: number) => (100 * n).toFixed(1).replace('.', ',') + '%'
export function LayersPanel({
  r,
  t,
  clip,
  size,
}: {
  r: Reviews
  t: Transport
  clip?: Clip
  size: [number, number]
}) {
  const [list, set] = useState<Layer[]>([])
  const still = !t.playing
  const dom = !!clip && /\.html?$/i.test(clip.src)
  useEffect(() => {
    if (!still || !dom) return
    const id = crypto.randomUUID()
    const receive = (e: MessageEvent) => {
      if (e.origin !== 'null' || e.data?.studio !== 'layers' || e.data.id !== id) return
      if (!Array.isArray(e.data.layers)) return
      set(
        e.data.layers
          .slice(0, 300)
          .filter(
            (l: Layer) =>
              Array.isArray(l?.box) && l.box.length === 4 && l.box.every((n) => n >= 0 && n <= 1),
          )
          .map((l: Layer) => ({
            box: l.box,
            label: String(l.label).slice(0, 200) || 'Elemento',
            selector: String(l.selector).slice(0, 4096),
            tag: String(l.tag).slice(0, 30),
            depth: Math.min(12, Number(l.depth) || 0),
          })),
      )
    }
    addEventListener('message', receive)
    const ask = () =>
      document
        .querySelector<HTMLIFrameElement>('[data-current] iframe.active')
        ?.contentWindow?.postMessage({ studio: 'layers', id }, '*')
    const timers = [150, 700].map((ms) => setTimeout(ask, ms))
    return () => {
      timers.forEach(clearTimeout)
      removeEventListener('message', receive)
      r.hover(null)
    }
  }, [t.frame, still, dom, clip?.src])
  const mark = (l: Layer): Mark => ({
    kind: 'element',
    label: l.label,
    ...(l.selector && { selector: l.selector }),
    points: [
      [l.box[0], l.box[1]],
      [l.box[2], l.box[3]],
    ],
  })
  const chosen = r.inspection.mark
  const [x, y] = chosen?.points[0] ?? [0, 0]
  const [u, v] = chosen?.points[1] ?? [x, y]
  return (
    <div className="dock-body">
      {chosen && (
        <div className="element-card">
          <b>{chosen.label || 'Marca no quadro'}</b>
          {chosen.selector && <code>{chosen.selector}</code>}
          <dl>
            <dt>Posição</dt>
            <dd>
              {Math.round(x * size[0])}, {Math.round(y * size[1])} px
            </dd>
            {chosen.points.length > 1 && (
              <>
                <dt>Tamanho</dt>
                <dd>
                  {Math.round(Math.abs(u - x) * size[0])} × {Math.round(Math.abs(v - y) * size[1])} px (
                  {percent(Math.abs(u - x))} da largura)
                </dd>
              </>
            )}
          </dl>
        </div>
      )}
      <div className="dock-scroll layers">
        {!dom ? (
          <div className="dock-empty">
            <MousePointerClick size={20} />
            <b>Aponte direto na imagem</b>
            <p>
              Esta cena é desenhada como um quadro só, sem camadas separadas. Clicar, circular e desenhar
              funcionam do mesmo jeito.
            </p>
          </div>
        ) : !still ? (
          <div className="dock-empty">
            <Layers2 size={20} />
            <b>Pause para ver as camadas</b>
          </div>
        ) : (
          list.map((l, i) => (
            <button
              key={i}
              className="layer-row"
              style={{ paddingLeft: 12 + l.depth * 12 }}
              data-active={!!chosen?.selector && chosen.selector === l.selector}
              title={l.selector}
              onPointerEnter={() => r.hover(mark(l))}
              onPointerLeave={() => r.hover(null)}
              onClick={() => r.inspection.onMark(mark(l))}
            >
              <span>{l.label}</span>
              <small>{l.tag}</small>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
