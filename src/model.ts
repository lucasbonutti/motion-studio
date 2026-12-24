import { createContext, useContext, useEffect, useState } from 'react'

export type Project = {
  id: string
  path: string
  description: string
  archived: boolean
  updatedAt: string
  createdAt: string
}
export type Channel = Project & { name: string; language: string; color: string; videos: Video[] }
export type Video = Project & { title: string; format: string; duration: number; status: string }
export type Reference = {
  id: string
  title: string
  author: string
  platform: string
  width: number
  height: number
  codec: string
  language: string
  score: number | null
  tags: string[]
  techniques: string[]
  duration: number
  priority: boolean
  source: string | null
  poster: string | null
  sheet: string | null
  video: string
}
export type Technique = {
  id: string
  name: string
  family: string
  objective: string
  examples: string[]
  sheet: string
  layers: string
  logic: string
  parameters: string
  test: string
  occurrences: number
}
export type Library = { references: Reference[]; techniques: Technique[]; warning?: string }
export type Editor =
  { kind: 'channel'; channel?: Channel } | { kind: 'video'; channel: Channel; video?: Video }
export type Overlay =
  | Editor
  | { kind: 'search' | 'settings' }
  | { kind: 'reference'; id: string }
  | { kind: 'technique'; id: string }
export type Workspace = Library & {
  channels: Channel[]
  channelsPath: string
  favorites: string[]
  favorite: (id: string) => void
  open: (overlay: Overlay) => void
  close: () => void
  refresh: () => Promise<void>
  notify: (s: string) => void
}
export const Studio = createContext<Workspace | null>(null)
export function useStudio() {
  return useContext(Studio)!
}
export const statusLabels: Record<string, string> = {
  draft: 'Rascunho',
  storyboard: 'Storyboard',
  production: 'Em produção',
  review: 'Em revisão',
  completed: 'Concluído',
}
export const statuses = Object.keys(statusLabels)

export const projectInstructions = 'Leia o CLAUDE.md da raiz do projeto.'

export function videoScope(workspace: string, identity: boolean) {
  return (
    projectInstructions +
    ' Trabalhe em “' +
    workspace +
    '”.' +
    (identity ? ' Siga a identidade em ../../SKILL.md.' : '')
  )
}
export const clock = (t: number) =>
  Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
export const date = (s: string) =>
  new Date(s).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
export const count = (num: number, noun: string, plural = noun + 's') =>
  num + ' ' + (num === 1 ? noun : plural)
export const normal = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
export function match(q: string, ...parts: unknown[]) {
  const content = normal(parts.join(' '))
  return normal(q)
    .split(/\s+/)
    .every((word) => content.includes(word))
}
export const channelUrl = (channel: Channel) => '#/channels/' + channel.id
export const videoUrl = (c: Channel, v: Video) => '#/editor/' + c.id + '/' + v.id
export const active = <T extends Project>(items: T[]) => items.filter((it) => !it.archived)
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: body ? { 'Content-Type': 'application/json' } : {},
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Falha ao acessar o estúdio.')
  return data
}
export function useLocal<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem('studio.' + key) ?? 'null') ?? initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('studio.' + key, JSON.stringify(value))
    } catch {
      /* private window */
    }
  }, [key, value])
  return [value, set] as const
}
