import { useEffect, useRef } from 'react'
import { api } from '../model'
import type { Reviews } from './Notes'
import type { Transport } from './playback'

// Leaves what is on screen in review/current.json, so "change this one" works in the chat.
export function usePointer(id: string, t: Transport, r: Reviews, enabled: boolean) {
  const { frame, fps, scene, src, revision } = r.here
  const mark = r.inspection.mark
  const range = t.pointIn !== null || t.pointOut !== null ? [t.pointIn ?? 0, t.pointOut ?? t.last] : null
  const body = { frame, fps, scene, src, revision, range, mark, ...(r.jpeg && { image: r.jpeg }) }
  const key = JSON.stringify([frame, revision, range, mark, !!r.jpeg])
  const latest = useRef(body)
  latest.current = body
  useEffect(() => {
    if (!enabled || t.playing || id === 'demo') return
    const timer = setTimeout(() => {
      api('pointer/' + id, 'POST', latest.current).catch(() => {})
    }, 700)
    return () => clearTimeout(timer)
  }, [id, key, enabled, t.playing])
}
