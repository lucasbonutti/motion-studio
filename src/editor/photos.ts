import { useEffect, useRef, useState } from 'react'
import { asset, type Clip, type Manifest } from './playback'

export type Moment = { frame: number; clip: Clip; image?: string }
type Photos = { revision?: string; map: Record<number, string> }
const kinds: [RegExp, string][] = [
  [/\.html?$/i, 'html'],
  [/\.m?js$/i, 'module'],
  [/\.(webm|mp4|mov|m4v)$/i, 'video'],
]
const kindOf = (src: string) => kinds.find(([test]) => test.test(src))?.[1] ?? 'image'

// Evenly spaced moments. Every scene gets at least its first frame.
export function moments(clips: Clip[], total: number, amount = 30) {
  return clips.flatMap((clip) => {
    const length = clip.end - clip.first
    const n = Math.max(1, Math.min(length, Math.round((amount * length) / total)))
    return Array.from({ length: n }, (_, i) => ({
      clip,
      frame: clip.first + Math.floor((i * length) / n),
    }))
  })
}

async function reduce(jpeg: string) {
  const image = new Image()
  image.src = jpeg
  await image.decode()
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 340 / image.naturalHeight)
  canvas.width = Math.round(image.naturalWidth * scale)
  canvas.height = Math.round(image.naturalHeight * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.82)
}

// Photographs each moment in a second, isolated stage while the player is idle. The images are
// the exact frames, whatever the technique. Scenes that cannot be photographed keep the
// thumbnails delivered by the author.
export function usePhotos(
  m: Manifest | undefined,
  list: { frame: number; clip: Clip }[],
  size: [number, number],
  idle: boolean,
) {
  const [photos, set] = useState<Photos>({ map: {} })
  const host = useRef<HTMLDivElement>(null)
  const refused = useRef(new Set<string>())
  const have = photos.revision === m?.revision ? photos.map : {}
  const [width, height] = size
  const missing = list.filter(
    ({ frame, clip }) => !(frame in have) && !refused.current.has(m?.revision + clip.src),
  )
  const target = missing[0]?.clip
  const wanted = useRef(missing)
  wanted.current = missing
  const key =
    m && target
      ? [m.revision, target.index, target.src, list.length, list[list.length - 1].frame].join(' ')
      : ''
  useEffect(() => {
    if (!m || !target || !idle || !host.current) return
    const queue = wanted.current.filter((x) => x.clip.index === target.index)
    const view = document.createElement('iframe')
    view.setAttribute('sandbox', 'allow-scripts')
    view.tabIndex = -1
    view.width = String(width)
    view.height = String(height)
    view.title = 'Fotografia dos quadros'
    let id = ''
    let timer = 0
    let alive = true
    const stop = () => {
      alive = false
      clearTimeout(timer)
      removeEventListener('message', receive)
      view.remove()
    }
    const refuse = () => {
      stop()
      refused.current.add(m.revision + target.src)
      set((p) => ({ ...p }))
    }
    const tick = (frame: number) => ({
      time: (frame - target.first) / m.fps,
      frame: frame - target.first,
      fps: m.fps,
      width,
      height,
      duration: (target.end - target.first) / m.fps,
      globalTime: frame / m.fps,
      playing: false,
      rate: 1,
    })
    const ask = () => {
      const next = queue[0]
      if (!next) return stop()
      clearTimeout(timer)
      timer = window.setTimeout(refuse, 6000)
      id = crypto.randomUUID()
      view.contentWindow?.postMessage({ studio: 'draw', tick: tick(next.frame) }, '*')
      view.contentWindow?.postMessage({ studio: 'capture', id, frame: next.frame - target.first }, '*')
    }
    function receive(e: MessageEvent) {
      if (!alive || e.source !== view.contentWindow || e.origin !== 'null') return
      const type = e.data?.studio
      if (type === 'boot') {
        timer = window.setTimeout(refuse, 12000)
        view.contentWindow!.postMessage(
          {
            studio: 'init',
            src: new URL(asset(m!, target!.src), location.href).href,
            still: false,
            width,
            height,
            kind: kindOf(target!.src),
            tick: tick(queue[0].frame),
          },
          '*',
        )
      } else if (type === 'error') refuse()
      else if (type === 'drawn' && !id) ask()
      else if (type === 'captured' && e.data.id === id) {
        const jpeg = e.data.image
        const { frame } = queue.shift()!
        if (typeof jpeg !== 'string' || !jpeg.startsWith('data:image/jpeg;base64,')) return refuse()
        void reduce(jpeg)
          .then((image) => {
            if (!alive) return
            set((p) => ({
              revision: m!.revision,
              map: { ...(p.revision === m!.revision ? p.map : {}), [frame]: image },
            }))
            if (queue.length) ask()
            else stop()
          })
          .catch(refuse)
      }
    }
    addEventListener('message', receive)
    view.src = '/stage'
    host.current.append(view)
    return stop
  }, [key, idle, width, height])
  return { photos: have, host }
}

export function withImages(
  list: { frame: number; clip: Clip }[],
  photos: Record<number, string>,
  m?: Manifest,
): Moment[] {
  return list.map(({ frame, clip }) => {
    const given = clip.frames?.length
      ? clip.frames[Math.floor(((frame - clip.first) * clip.frames.length) / (clip.end - clip.first))]
      : clip.poster
    return { frame, clip, image: photos[frame] ?? (given && m ? asset(m, given) : clip.still) }
  })
}
