import { useLayoutEffect, useState, useRef, type ReactNode } from 'react'
import { AlertTriangle, Clapperboard, FolderOpen, LoaderCircle } from 'lucide-react'
import { asset, type Clip, type Manifest, type Transport } from './playback'
import { AnnotationLayer, MarkGraphic, type Inspection } from './AnnotationLayer'

type FrameSource = { key: string; clip: Clip; src: string; width: number; height: number; fps: number }
type Tick = { frame: number; playing: boolean; rate: number }

function source(m: Manifest, c: Clip, w: number, h: number): FrameSource {
  const url = new URL(asset(m, c.src), location.href).href
  return {
    key: url + '#' + [c.index, c.first, c.end].join(),
    clip: c,
    src: url,
    width: w,
    height: h,
    fps: m.fps,
  }
}
function kind(url: string) {
  const path = new URL(url).pathname
  if (/\.html?$/i.test(path)) return 'html'
  if (/\.m?js$/i.test(path)) return 'module'
  return /\.(webm|mp4|mov|m4v)$/i.test(path) ? 'video' : 'image'
}
function Surface({
  data,
  visible,
  live,
  done,
  report,
  thumbnail,
}: {
  thumbnail: (image: string) => void
  data: FrameSource
  visible: boolean
  live: Tick | null
  done: (key: string) => void
  report: (key: string, s: string) => void
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const booted = useRef(false)
  const { src, clip, width, height, fps, key } = data
  const local = live ? live.frame - clip.first : 0
  const tick = {
    time: local / fps,
    frame: local,
    fps,
    width,
    height,
    duration: (clip.end - clip.first) / fps,
    globalTime: (clip.first + local) / fps,
    playing: live?.playing ?? false,
    rate: live?.rate ?? 1,
  }
  const latest = useRef(tick)
  latest.current = tick
  const callbacks = useRef({ done, report, thumbnail })
  callbacks.current = { done, report, thumbnail }
  useLayoutEffect(() => {
    const view = ref.current!
    let ready = false
    const timeout = setTimeout(() => {
      if (!ready)
        callbacks.current.report(
          key,
          'A cena está demorando para responder. Confira o arquivo ou tente recarregar.',
        )
    }, 12000)
    function message(e: MessageEvent) {
      if (!view.contentWindow || e.source !== view.contentWindow || e.origin !== 'null') return
      switch (e.data?.studio) {
        case 'boot':
          booted.current = true
          view.contentWindow.postMessage(
            {
              studio: 'init',
              src,
              still: !clip.poster && !clip.still,
              width,
              height,
              kind: kind(src),
              tick: latest.current,
            },
            '*',
          )
          break
        case 'still': {
          const img = e.data.image
          if (
            typeof img === 'string' &&
            img.length < 100000 &&
            img.startsWith('data:image/jpeg;base64,')
          )
            callbacks.current.thumbnail(img)
          break
        }
        case 'drawn':
          if (!ready) {
            ready = true
            clearTimeout(timeout)
            callbacks.current.done(key)
          }
          break
        case 'error':
          clearTimeout(timeout)
          callbacks.current.report(
            key,
            String(e.data.message || 'Falha no código da cena.').slice(0, 400),
          )
      }
    }
    addEventListener('message', message)
    view.src = '/stage'
    return () => {
      removeEventListener('message', message)
      clearTimeout(timeout)
    }
  }, [key, src, width, height])
  useLayoutEffect(() => {
    if (booted.current)
      ref.current?.contentWindow?.postMessage({ studio: 'draw', tick: latest.current }, '*')
  }, [local, tick.playing, tick.rate])
  return (
    <iframe
      ref={ref}
      width={width}
      height={height}
      title={clip.title}
      aria-hidden={!visible}
      tabIndex={-1}
      className={visible ? 'active' : ''}
      sandbox="allow-scripts"
    />
  )
}

export function Preview({
  manifest,
  clips,
  current,
  format,
  t,
  overlay,
  files,
  refresh,
  loading,
  zoom,
  serial,
  onStill,
  inspection,
}: {
  inspection?: Inspection
  onStill: (index: number, image: string) => void
  manifest?: Manifest
  clips: Clip[]
  current: number
  format: string
  t: Transport
  overlay?: ReactNode
  files: () => void
  refresh: () => void
  loading: boolean
  zoom: number
  serial: number
}) {
  const [width, height] =
    format === '9:16' ? [1080, 1920] : format === '16:9' ? [1920, 1080] : [1080, 1080]
  const host = useRef<HTMLDivElement>(null)
  const [scale, resize] = useState(0)
  const [ready, change] = useState<Record<string, 'ok' | string>>({})
  const old = useRef<FrameSource | undefined>(undefined)
  useLayoutEffect(() => {
    const el = host.current!
    const observer = new ResizeObserver(() => {
      resize(Math.min((el.clientWidth - 40) / width, (el.clientHeight - 28) / height))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [width, height])
  function scene(i: number) {
    if (!manifest || !clips[i]) return
    const s = source(manifest, clips[i], width, height)
    s.key += ':' + serial
    return s
  }
  const target = scene(current)
  const next = scene(current + 1)
  const previous = scene(current - 1)
  const result = target ? ready[target.key] : undefined
  const good = result === 'ok'
  const shown = good ? target : old.current?.clip.index === target?.clip.index ? old.current : undefined
  const layers = new Map<string, FrameSource>()
  for (const s of [target, next, previous, shown]) if (s) layers.set(s.key, s)
  const layerKey = [...layers.keys()].join('|')
  useLayoutEffect(() => {
    if (good) old.current = target
    if (!target) old.current = undefined
    change((before) => Object.fromEntries(Object.entries(before).filter(([k]) => layers.has(k))))
  }, [layerKey, good])
  const remember = (key: string, value: string) => change((prev) => ({ ...prev, [key]: value }))
  let message: ReactNode
  if (loading || (target && !shown && !result))
    message = <LoaderCircle className="working" aria-label="Carregando cena" />
  else if (!target)
    message = (
      <div className="waiting">
        <Clapperboard size={33} />
        <h2>Aguardando a primeira cena</h2>
        <p>Quando o agente salvar a prévia na pasta deste vídeo, ela aparecerá aqui.</p>
        <button onClick={files} className="btn">
          <FolderOpen />
          Arquivos do vídeo
        </button>
      </div>
    )
  const w = Math.max(1, width * scale * zoom),
    h = Math.max(1, height * scale * zoom)
  return (
    <div className="preview-port" ref={host}>
      <div className="preview-align">
        {target && (
          <div className="preview-plane" style={{ width: w, height: h }}>
            <div
              className="preview-scale"
              style={{ width, height, transform: 'scale(' + w / width + ')' }}
            >
              {[...layers.values()].map((s) => (
                <Surface
                  key={s.key}
                  data={s}
                  visible={shown?.key === s.key}
                  thumbnail={(image) => {
                    if (s.key === target.key || s.key === next?.key || s.key === previous?.key)
                      onStill(s.clip.index, image)
                  }}
                  live={
                    target.key === s.key
                      ? t
                      : shown?.key === s.key
                        ? {
                            frame: Math.max(s.clip.first, Math.min(s.clip.end - 1, t.frame)),
                            rate: t.rate,
                            playing: false,
                          }
                        : null
                  }
                  done={(k) => remember(k, 'ok')}
                  report={remember}
                />
              ))}
            </div>
            {overlay}
            {inspection &&
              good &&
              (t.playing ? (
                inspection.mark && <MarkGraphic mark={inspection.mark} />
              ) : (
                <AnnotationLayer
                  key={target.key + ':' + t.frame}
                  inspection={inspection}
                  frame={t.frame - target.clip.first}
                />
              ))}
          </div>
        )}
        {message}
        {result && !good && (
          <div role="alert" className="scene-error">
            <AlertTriangle size={18} />
            <b>Confira a cena</b>
            <span>{result}</span>
            <button className="btn" onClick={refresh}>
              Tentar novamente
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
