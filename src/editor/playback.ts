import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../model'

export type Scene = { title: string; src: string; start: number; poster?: string; frames?: string[] }
export type Clip = Scene & { first: number; end: number; index: number; still?: string }
export type Track = {
  kind: 'music' | 'effect'
  title: string
  src: string
  start: number
  volume: number
  duration?: number
  fadeIn?: number
  fadeOut?: number
  revision: string
}
// "voice", or the kind of a group of separate files.
export type Channel = 'voice' | Track['kind']
export type Manifest = {
  tracks: Track[]
  files: { path: string; size: number }[]
  nativeDuration?: number
  fps: number
  scenes: Scene[]
  revision: string
  assetBase: string
  narration: string | null
  embeddedAudio?: string
  audioRevision: string | null
}
export function asset(m: Manifest, path: string, audio = false) {
  return (
    m.assetBase +
    path.split('/').map(encodeURIComponent).join('/') +
    '?v=' +
    (audio ? m.audioRevision : m.revision)
  )
}
export const bound = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export const pad = (v: number) => String(v).padStart(2, '0')
export function timestamp(frame: number, fps: number, detail = true) {
  const s = Math.floor(frame / fps + 1e-8)
  const hours = Math.floor(s / 3600)
  return (
    (hours ? pad(hours) + ':' : '') +
    pad(Math.floor((s % 3600) / 60)) +
    ':' +
    pad(s % 60) +
    (detail ? ':' + pad(Math.max(0, frame - Math.ceil(s * fps - 1e-8))) : '')
  )
}
export function clips(items: Scene[], fps: number, total: number): Clip[] {
  return items
    .map((scene, index) => ({
      ...scene,
      index,
      first: Math.round(scene.start * fps),
      end: Math.min(total, items[index + 1] ? Math.round(items[index + 1].start * fps) : total),
    }))
    .filter((c) => c.first < c.end)
}
export function useManifest(id: string) {
  const [data, set] = useState<Manifest>()
  const [issue, problem] = useState('')
  const [reload, refresh] = useState(0)
  useEffect(() => {
    let active = true,
      timer: number
    async function check() {
      try {
        const m = await api<Manifest>('preview/' + id + '/manifest')
        if (!active) return
        set((prev) => (prev?.revision === m.revision && prev.assetBase === m.assetBase ? prev : m))
        problem('')
      } catch (err) {
        if (active) problem((err as Error).message || 'O estúdio local está indisponível.')
      } finally {
        if (active) timer = window.setTimeout(check, document.hidden ? 3000 : 850)
      }
    }
    void check()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [id, reload])
  return { data, issue, reload, refresh: () => refresh((n) => n + 1) }
}

// Downsample peak magnitudes once. Playback itself stays on the browser's media clock.
export async function waveform(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error('Falha ao carregar a voz.')
  if (Number(response.headers.get('Content-Length')) > 200 * 1024 * 1024) {
    await response.body?.cancel()
    throw Error('Arquivo muito grande para calcular a forma de onda.')
  }
  const buffer = await response.arrayBuffer()
  if (signal.aborted) return
  const context = new OfflineAudioContext(1, 1, 12000)
  const decoded = await context.decodeAudioData(buffer)
  if (signal.aborted) return
  const peaks = new Float32Array(Math.min(30000, Math.ceil(decoded.duration * 240)))
  const stride = decoded.length / peaks.length
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const samples = decoded.getChannelData(c)
    for (let i = 0; i < peaks.length; i++) {
      let peak = peaks[i]
      for (let j = Math.floor(i * stride); j < Math.floor((i + 1) * stride); j++)
        peak = Math.max(peak, Math.abs(samples[j]))
      peaks[i] = peak
    }
  }
  return peaks
}
export const trackUrl = (m: Manifest, track: Track) =>
  m.assetBase + track.src.split('/').map(encodeURIComponent).join('/') + '?v=' + track.revision

// Fades and level at an instant of the clip. The export applies the same values.
const ramp = (elapsed: number, duration: number) => (duration > 0 ? bound(elapsed / duration, 0, 1) : 1)
type Sound = {
  track: Track
  el?: HTMLAudioElement
  buffer?: AudioBuffer
  volume?: GainNode
  stop?: () => void
}

export function usePlayback(id: string, m: Manifest | undefined, estimate: number) {
  const fps = m?.fps ?? 30
  const sound = m?.narration || m?.embeddedAudio
  const embedded = !!m?.embeddedAudio && !m.narration
  const voice = m && sound ? asset(m, sound, true) : ''
  const audio = useRef<HTMLAudioElement | null>(null)
  const mix = useRef<Sound[]>([])
  const output = useRef<AudioContext | null>(null)
  const [off, silence] = useState<Partial<Record<Channel, boolean>>>({})
  const [solo, isolate] = useState<Channel | null>(null)
  const [lengths, measured] = useState<Record<string, number>>({})
  const [error, warn] = useState('')
  const [length, duration] = useState(0)
  const [playing, play] = useState(false)
  const [rate, speed] = useState(1)
  const [muted, mute] = useState(false)
  const [loop, repeat] = useState(false)
  const [pointIn, markIn] = useState<number | null>(null)
  const [pointOut, markOut] = useState<number | null>(null)
  const [frame, show] = useState(0)
  const total = Math.max(1, Math.ceil((length || estimate) * fps - 1e-6))
  const last = total - 1
  const pos = useRef(0)
  const anchor = useRef({ now: 0, frame: 0 })
  const run = useRef(false)
  const previousFPS = useRef(fps)
  const ready = !voice || length > 0
  const heard = (channel: Channel) => !muted && (solo ? solo === channel : !off[channel])
  const seconds = length || estimate
  const levels = useRef({ heard, rate, seconds })
  levels.current = { heard, rate, seconds }
  // Music and effects follow the main clock: the voice when there is one, the page otherwise.
  // An effect has to land on its frame, so it is scheduled ahead on the audio hardware clock.
  const follow = useCallback((seconds: number, moving: boolean) => {
    const { heard, rate, seconds: end } = levels.current
    for (const sound of mix.current) {
      const { track, el, buffer } = sound
      const local = seconds - track.start
      const length = Math.min(
        track.duration ?? Infinity,
        buffer?.duration || el?.duration || Infinity,
        end - track.start,
      )
      const fadeIn = Math.min(track.fadeIn ?? 0, length)
      const fadeOut = Math.min(track.fadeOut ?? 0, length)
      const level = heard(track.kind) ? track.volume : 0
      if (buffer) {
        const out = output.current
        if (!out || !moving || length <= 0 || local >= length || local < -0.4) {
          sound.stop?.()
          sound.stop = undefined
          continue
        }
        if (!sound.stop) {
          const node = out.createBufferSource()
          const volume = out.createGain()
          node.buffer = buffer
          node.playbackRate.value = rate
          const offset = Math.max(0, local)
          const when = out.currentTime + Math.max(0, -local) / rate
          // Effects can be shorter than a frame. Let the audio clock run the two
          // fades independently, as in FFmpeg, even when they overlap.
          let tail: AudioNode = node
          if (offset < fadeIn) {
            const rise = out.createGain()
            rise.gain.setValueAtTime(ramp(offset, fadeIn), when)
            rise.gain.linearRampToValueAtTime(1, when + (fadeIn - offset) / rate)
            tail = tail.connect(rise)
          }
          if (fadeOut > 0) {
            const fall = out.createGain()
            const start = Math.max(offset, length - fadeOut)
            fall.gain.setValueAtTime(ramp(length - start, fadeOut), when + (start - offset) / rate)
            fall.gain.linearRampToValueAtTime(0, when + (length - offset) / rate)
            tail = tail.connect(fall)
          }
          tail.connect(volume).connect(out.destination)
          node.start(when, offset, length - offset)
          sound.volume = volume
          sound.stop = () => {
            node.stop()
            volume.disconnect()
          }
        }
        sound.volume!.gain.value = level
        continue
      }
      if (!el) continue
      if (!moving || length <= 0 || local < 0 || local >= length) {
        if (!el.paused) el.pause()
        continue
      }
      el.volume = level * ramp(local, fadeIn) * ramp(length - local, fadeOut)
      if (el.playbackRate !== rate) el.playbackRate = rate
      if (el.paused) {
        el.currentTime = local
        void el.play().catch(() => {})
      } else if (Math.abs(el.currentTime - local) > 0.08 * Math.max(1, rate)) el.currentTime = local
    }
  }, [])
  const trackKey = m?.tracks.map((c) => JSON.stringify(c)).join('|') ?? ''
  useEffect(() => {
    if (!m) return
    const controller = new AbortController()
    const failed = (track: Track) => warn('Não foi possível abrir a faixa “' + track.title + '”.')
    const known = (track: Track, seconds: number) =>
      measured((prev) => ({ ...prev, [track.src + track.revision]: seconds }))
    mix.current = m.tracks.map((track) => {
      const sound: Sound = { track }
      if (track.kind === 'effect') {
        fetch(trackUrl(m, track), { signal: controller.signal })
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error())))
          .then((data) => new OfflineAudioContext(2, 1, 48000).decodeAudioData(data))
          .then((buffer) => {
            sound.buffer = buffer
            known(track, buffer.duration)
          })
          .catch(() => controller.signal.aborted || failed(track))
        return sound
      }
      const el = (sound.el = new Audio())
      el.preload = 'auto'
      el.onloadedmetadata = () => known(track, el.duration)
      el.onerror = () => failed(track)
      el.src = trackUrl(m, track)
      return sound
    })
    return () => {
      controller.abort()
      for (const { el, stop } of mix.current) {
        stop?.()
        if (!el) continue
        el.pause()
        el.onloadedmetadata = el.onerror = null
        el.removeAttribute('src')
        el.load()
      }
      mix.current = []
    }
  }, [trackKey, m?.assetBase])
  const seek = useCallback(
    (n: number) => {
      const f = bound(Math.round(n), 0, last)
      anchor.current = { now: performance.now(), frame: f }
      pos.current = f
      show(f)
      if (audio.current && audio.current.readyState >= 1) audio.current.currentTime = f / fps
      follow(0, false)
    },
    [fps, last, follow],
  )
  const pause = useCallback(() => {
    run.current = false
    play(false)
    audio.current?.pause()
    follow(0, false)
  }, [follow])
  useEffect(() => {
    const ratio = fps / previousFPS.current
    previousFPS.current = fps
    seek(pos.current * ratio)
    const clampPoint = (n: number | null) => (n === null ? null : bound(Math.round(n * ratio), 0, last))
    markIn(clampPoint)
    markOut(clampPoint)
  }, [fps, last, seek])
  useEffect(() => {
    pause()
    warn('')
    duration(0)
    if (!voice) return
    const a = new Audio()
    audio.current = a
    a.preload = 'auto'
    a.onloadedmetadata = () => {
      if (!Number.isFinite(a.duration) || a.duration <= 0) {
        warn('Duração do áudio indisponível.')
        return
      }
      duration(embedded ? estimate : a.duration)
    }
    a.onerror = () => {
      warn('Não foi possível abrir o áudio. Verifique o arquivo no Mac.')
      pause()
    }
    a.src = voice
    return () => {
      a.pause()
      a.onloadedmetadata = a.onerror = null
      a.removeAttribute('src')
      a.load()
      audio.current = null
    }
  }, [voice, pause, embedded, estimate])
  useEffect(() => {
    if (audio.current) {
      audio.current.muted = !levels.current.heard('voice')
      audio.current.playbackRate = rate
    }
    anchor.current = { now: performance.now(), frame: pos.current }
  }, [muted, off, solo, rate, voice])
  useEffect(() => follow(0, false), [rate, follow])
  useEffect(() => () => void output.current?.close(), [])
  const start = useCallback(() => {
    if (!ready) return
    if (
      (loop && (pos.current < (pointIn ?? 0) || pos.current >= (pointOut ?? last))) ||
      pos.current === last
    )
      seek(loop ? (pointIn ?? 0) : 0)
    else seek(pos.current)
    run.current = true
    play(true)
    if (mix.current.some((sound) => sound.track.kind === 'effect')) {
      output.current ??= new AudioContext()
      void output.current.resume()
    }
    if (audio.current) {
      const a = audio.current
      a.play().catch((e) => {
        if (run.current && audio.current === a && e.name !== 'AbortError') {
          warn('Clique em reproduzir para ativar o áudio.')
          pause()
        }
      })
    }
  }, [last, pointIn, pointOut, loop, ready, seek, pause])
  useEffect(() => {
    if (!playing) return
    let raf = 0
    function update(now: number) {
      if (!run.current) return
      const a = audio.current
      let time = a
        ? a.currentTime
        : anchor.current.frame / fps + (Math.max(0, now - anchor.current.now) * rate) / 1000
      const f = Math.floor(time * fps + 1e-6)
      if (a?.ended || f >= (loop ? (pointOut ?? last) + 1 : total)) {
        if (!loop) {
          pause()
          seek(last)
          return
        }
        seek(pointIn ?? 0)
        time = pos.current / fps
        if (a?.paused) void a.play().catch(pause)
      } else if (pos.current !== f) {
        pos.current = f
        show(f)
      }
      if (run.current) follow(time, true)
      raf = requestAnimationFrame(update)
    }
    raf = requestAnimationFrame(update)
    return () => cancelAnimationFrame(raf)
  }, [playing, loop, pointIn, pointOut, rate, fps, total, last, pause, seek, follow])
  const previous = useRef(0)
  const memory = 'studio.time.' + id
  useEffect(() => {
    if (!ready || !m || previous.current) return
    previous.current = 1
    let initial = 0
    try {
      initial = Number(sessionStorage.getItem(memory))
    } catch {}
    if (Number.isFinite(initial) && initial > 0) seek(initial * fps)
  }, [ready, m, memory, fps, seek])
  useEffect(() => {
    const save = () => {
      try {
        sessionStorage.setItem(memory, String(pos.current / previousFPS.current))
      } catch {}
    }
    addEventListener('pagehide', save)
    return () => {
      save()
      removeEventListener('pagehide', save)
    }
  }, [memory])
  const jump = (n: number) => {
    pause()
    seek(n)
  }
  const step = (n: number) => jump(pos.current + n)
  function toggle() {
    if (run.current) pause()
    else start()
  }
  function setIn() {
    if (pointOut !== null && pos.current >= pointOut) markOut(null)
    markIn(pos.current)
  }
  function setOut() {
    if (pointIn !== null && pos.current <= pointIn) markIn(null)
    markOut(pos.current)
  }
  function clear() {
    markIn(null)
    markOut(null)
    repeat(false)
  }
  function toggleLoop() {
    if (!loop && (pos.current < (pointIn ?? 0) || pos.current > (pointOut ?? last))) seek(pointIn ?? 0)
    repeat(!loop)
  }
  return {
    tracks: (m?.tracks ?? []).map((track, index) => {
      const natural = lengths[track.src + track.revision] ?? 0
      return {
        ...track,
        id: index + track.src,
        url: trackUrl(m!, track),
        natural,
        seconds: Math.min(track.duration ?? Infinity, natural || (track.duration ?? 1)),
      }
    }),
    off,
    solo,
    heard,
    toggleTrack: (channel: Channel) => silence((prev) => ({ ...prev, [channel]: !prev[channel] })),
    toggleSolo: (channel: Channel) => isolate((prev) => (prev === channel ? null : channel)),
    frame: bound(frame, 0, last),
    total,
    last,
    fps,
    playing,
    muted,
    rate,
    loop,
    pointIn,
    pointOut,
    voice,
    embedded,
    error,
    ready,
    seconds: length || estimate,
    start,
    pause,
    toggle,
    seek,
    jump,
    step,
    speed,
    mute,
    toggleLoop,
    setIn,
    setOut,
    clear,
    markIn,
    markOut,
    repeat,
  }
}
export type Transport = ReturnType<typeof usePlayback>
