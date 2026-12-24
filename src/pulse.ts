import { useCallback, useEffect, useRef, useState } from 'react'
import { api, videoUrl, type Channel, type Video } from './model'
import type { Manifest } from './editor/playback'
import type { Note } from './editor/Notes'

export type Sample = { name: string; src: string }
export type Board = {
  folder: string
  workspace: string
  previewGuide: string
  skillPath: string
  hasIdentity: boolean
  script: string
  scriptVersion: string | null
  images: Sample[]
  revision: string
  changed: boolean
  approvedAt: string | null
}
export type Pulse = { board: Board; notes: Note[]; manifest: Manifest | null }
export type Item = { channel: Channel; video: Video }
export type Step = {
  turn: 'you' | 'agent' | 'done'
  rank: number
  title: string
  action: string
  href: string
}

export const itemId = (channel: Channel, video: Video) => channel.id + '/' + video.id
export const editorUrl = videoUrl
// Comments on storyboard images share the review file of the video. One image per "frame".
export const onStoryboard = (n: Pick<Note, 'src' | 'fps'>) =>
  n.fps === 1 && n.src.startsWith('storyboard/')

// The studio never talks to an agent. It only remembers which version was on screen when the
// request was copied, so the video leaves the "your turn" list until something new arrives.
type Sent = Record<string, { kind: 'board' | 'preview'; revision: string; at: string }>
const key = 'studio.sent'
function sentList(): Sent {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
export function markSent(id: string, kind: 'board' | 'preview', revision: string) {
  try {
    const list = { ...sentList(), [id]: { kind, revision, at: new Date().toISOString() } }
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    /* private window */
  }
}

const plural = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
export function nextStep({ channel, video }: Item, { board, notes, manifest }: Pulse): Step {
  const editor = editorUrl(channel, video)
  const you = (rank: number, title: string, action: string, href: string): Step => ({
    turn: 'you',
    rank,
    title,
    action,
    href,
  })
  const hasPreview = !!manifest?.scenes.length
  if (video.status === 'Concluído')
    return {
      turn: 'done',
      rank: 9,
      title: 'Concluído',
      action: 'Assistir',
      href: editor,
    }
  const sent = sentList()[itemId(channel, video)]
  if (
    sent &&
    sent.revision === (sent.kind === 'board' ? board.revision : (manifest?.revision ?? '')) &&
    !(board.approvedAt && board.approvedAt > sent.at) &&
    !notes.some((n) => n.updatedAt && n.updatedAt > sent.at)
  ) {
    const since = new Date(sent.at)
    const today = since.toDateString() === new Date().toDateString()
    return {
      turn: 'agent',
      rank: 8,
      title:
        'Com o agente desde ' +
        (today
          ? since.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : since.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })),
      action: 'Abrir',
      href: editor,
    }
  }
  if (hasPreview) {
    const film = notes.filter((n) => !onStoryboard(n))
    const revised = film.filter((n) => n.status === 'revised').length
    const pending = film.filter((n) => n.status === 'pending').length
    if (revised)
      return you(
        0,
        plural(revised, 'correção para conferir', 'correções para conferir'),
        'Conferir',
        editor,
      )
    if (pending)
      return you(
        2,
        plural(pending, 'nota para mandar ao agente', 'notas para mandar ao agente'),
        'Ver notas',
        editor,
      )
    return you(3, 'Prévia pronta para assistir', 'Assistir', editor)
  }
  if (board.images.length && !board.approvedAt) {
    const comments = notes.filter((n) => onStoryboard(n) && n.status === 'pending').length
    if (comments)
      return you(
        2,
        plural(
          comments,
          'comentário no storyboard para mandar',
          'comentários no storyboard para mandar',
        ),
        'Ver storyboard',
        editor + '/storyboard',
      )
    return you(
      1,
      board.changed ? 'O storyboard mudou depois da aprovação' : 'Storyboard esperando sua aprovação',
      'Ver storyboard',
      editor + '/storyboard',
    )
  }
  if (board.approvedAt)
    return you(
      4,
      'Storyboard aprovado, falta pedir a produção',
      'Pegar o pedido',
      editor + '/storyboard',
    )
  if (board.script.trim())
    return you(5, 'Roteiro pronto, falta pedir o storyboard', 'Pegar o pedido', editor + '/storyboard')
  return you(6, 'Falta o roteiro', 'Adicionar roteiro', editor + '/roteiro')
}

async function readPulse(id: string): Promise<Pulse | null> {
  const [board, review, manifest] = await Promise.allSettled([
    api<Board>('production/' + id),
    api<{ notes: Note[] }>('review/' + id),
    api<Manifest>('preview/' + id + '/manifest'),
  ])
  if (board.status === 'rejected') return null
  return {
    board: board.value,
    notes: review.status === 'fulfilled' ? review.value.notes.filter((n) => n.status !== 'deleted') : [],
    manifest: manifest.status === 'fulfilled' ? manifest.value : null,
  }
}

export function usePulses(items: Item[]) {
  const [pulses, set] = useState<Record<string, Pulse | null>>({})
  const ids = items.map((i) => itemId(i.channel, i.video)).join(' ')
  const run = useRef(0)
  const refresh = useCallback(async () => {
    if (document.hidden) return
    const turn = ++run.current
    const list = ids.split(' ').filter(Boolean)
    const next: Record<string, Pulse | null> = {}
    for (let i = 0; i < list.length; i += 8)
      await Promise.all(list.slice(i, i + 8).map(async (id) => (next[id] = await readPulse(id))))
    if (turn !== run.current) return
    set((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }, [ids])
  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, 8000)
    window.addEventListener('focus', refresh)
    return () => {
      run.current++
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return { pulses, ready: ids.split(' ').every((id) => !id || id in pulses) }
}
