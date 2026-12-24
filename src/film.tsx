import { useEffect, useState } from 'react'
import { clock, statusLabels, videoUrl, type Channel, type Video } from './model'
import { asset, type Manifest } from './editor/playback'
import { nextStep, type Pulse } from './pulse'

export type Shot = { src: string; time: number }
export const proportion = (format: string) => {
  const [w, h] = format.split(':').map(Number)
  return w > 0 && h > 0 ? w / h : 9 / 16
}

export function sceneShots(m: Manifest, duration: number): Shot[] {
  return m.scenes.flatMap((scene, i) => {
    const end = Math.max(scene.start + 0.1, m.scenes[i + 1]?.start ?? m.nativeDuration ?? duration)
    const list = scene.frames?.length ? scene.frames : scene.poster ? [scene.poster] : []
    return list.map((file, k) => ({
      src: asset(m, file),
      time: scene.start + ((end - scene.start) * k) / list.length,
    }))
  })
}

// An MP4 delivered without thumbnails still shows its own images. One decoder at a time.
const extracted = new Map<string, Promise<Shot[]>>()
let decoding: Promise<unknown> = Promise.resolve()
function extract(url: string, amount = 14) {
  let result = extracted.get(url)
  if (!result) {
    result = decoding.then(() => decode(url, amount)).catch(() => [])
    decoding = result
    extracted.set(url, result)
  }
  return result
}
async function decode(url: string, amount: number): Promise<Shot[]> {
  const video = document.createElement('video')
  const wait = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('timeout')), 8000)
      video.addEventListener(event, () => (clearTimeout(timer), resolve()), { once: true })
      video.addEventListener('error', () => (clearTimeout(timer), reject(Error('video'))), {
        once: true,
      })
    })
  video.muted = true
  video.preload = 'auto'
  try {
    const loaded = wait('loadeddata')
    video.src = url
    await loaded
    const canvas = document.createElement('canvas')
    canvas.height = 360
    canvas.width = Math.max(1, Math.round((360 * video.videoWidth) / video.videoHeight))
    const ctx = canvas.getContext('2d')!
    const shots: Shot[] = []
    for (let i = 0; i < amount; i++) {
      const time = ((i + 0.5) * video.duration) / amount
      const seeked = wait('seeked')
      video.currentTime = time
      await seeked
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      shots.push({ src: canvas.toDataURL('image/jpeg', 0.8), time })
    }
    return shots
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

export function useShots(video: Video, pulse?: Pulse | null) {
  const m = pulse?.manifest
  const ready = m ? sceneShots(m, video.duration) : []
  const only = m?.scenes.length === 1 ? m.scenes[0].src : ''
  const url = m && !ready.length && /\.(mp4|webm|m4v|mov)$/i.test(only) ? asset(m, only) : ''
  const [found, set] = useState<{ url: string; shots: Shot[] }>({ url: '', shots: [] })
  useEffect(() => {
    if (!url) return
    let alive = true
    void extract(url).then((shots) => alive && set({ url, shots }))
    return () => {
      alive = false
    }
  }, [url])
  if (ready.length) return { shots: ready, from: 'preview' as const }
  if (url) return { shots: found.url === url ? found.shots : [], from: 'preview' as const }
  const images = pulse?.board.images ?? []
  return { shots: images.map((image) => ({ src: image.src, time: 0 })), from: 'storyboard' as const }
}

// Opens the editor. Moving across the picture runs through the film.
export function VideoCard({
  channel,
  video,
  pulse,
  owner = false,
}: {
  channel: Channel
  video: Video
  pulse?: Pulse | null
  owner?: boolean
}) {
  const { shots } = useShots(video, pulse)
  const [at, seek] = useState<number | null>(null)
  const next = pulse ? nextStep({ channel, video }, pulse) : null
  const shot = shots[at ?? Math.floor(shots.length * 0.4)]
  return (
    <a
      className="video-card"
      href={next?.href ?? videoUrl(channel, video)}
      title={next ? next.title : undefined}
    >
      <span
        className="video-cover"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const part = (e.clientX - box.left) / box.width
          if (shots.length > 1)
            seek(Math.max(0, Math.min(shots.length - 1, Math.floor(part * shots.length))))
        }}
        onPointerLeave={() => seek(null)}
      >
        {shot ? (
          <img
            src={shot.src}
            alt=""
            draggable={false}
            style={{ aspectRatio: proportion(video.format) }}
          />
        ) : (
          <i style={{ aspectRatio: proportion(video.format) }} />
        )}
        {at !== null && shots.length > 1 && (
          <span className="cover-time" style={{ left: ((at + 0.5) / shots.length) * 100 + '%' }} />
        )}
        <small>{clock(video.duration)}</small>
      </span>
      <b>{video.title}</b>
      {owner && <span className="video-owner">{channel.name}</span>}
      <span className="turn" data-turn={video.archived ? undefined : next?.turn}>
        {video.archived ? 'Arquivado' : (next?.title ?? statusLabels[video.status])}
      </span>
    </a>
  )
}
