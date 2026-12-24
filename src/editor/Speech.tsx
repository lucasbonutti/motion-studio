import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { AudioLines, LoaderCircle, Mic, RefreshCw } from 'lucide-react'
import { api, normal } from '../model'
import { timestamp, type Manifest, type Transport } from './playback'

type Word = { text: string; start: number; end: number }
export type Phrase = Word & { words?: Word[] }
type Speech = {
  phrases: Phrase[]
  audioRevision: string | null
  job: { state: 'running' | 'failed'; message?: string } | null
}
const none: Speech = { phrases: [], audioRevision: null, job: null }

export function useSpeech(id: string, m?: Manifest) {
  const [data, set] = useState(none)
  const [error, warn] = useState('')
  const route = 'speech/' + id
  const running = data.job?.state === 'running'
  const load = useCallback(
    async (method = 'GET') => {
      if (id === 'demo') return
      try {
        set(await api<Speech>(route, method, method === 'POST' ? {} : undefined))
        warn('')
      } catch (e) {
        warn((e as Error).message)
      }
    },
    [id, route],
  )
  useEffect(() => {
    void load()
  }, [load, m?.audioRevision])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(load, 1500)
    return () => clearInterval(timer)
  }, [running, load])
  const stale = !!data.phrases.length && (!m?.audioRevision || data.audioRevision !== m.audioRevision)
  return {
    ...data,
    running,
    stale,
    phrases: stale ? none.phrases : data.phrases,
    error: error || (data.job?.state === 'failed' ? data.job.message || 'A transcrição falhou.' : ''),
    sync: () => load('POST'),
  }
}

export function SpeechPanel({
  speech,
  t,
  upload,
  demo,
}: {
  speech: ReturnType<typeof useSpeech>
  t: Transport
  upload: () => void
  demo: boolean
}) {
  const { phrases, running, stale, error, sync } = speech
  const [q, query] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const now = t.frame / t.fps + 0.001
  const current = phrases.findLastIndex((p) => p.start <= now)
  useEffect(() => {
    if (!q) list.current?.querySelector('[data-now="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, q])
  const go = (seconds: number) => t.jump(Math.ceil(seconds * t.fps - 1e-6))
  const wanted = normal(q)
  if (!t.voice)
    return (
      <div className="dock-body">
        <div className="dock-empty">
          <Mic size={20} />
          <b>Sem narração</b>
          <p>
            {demo
              ? 'A demonstração não tem som.'
              : 'A narração define o tempo do vídeo. Com ela aqui, o texto falado vira um índice: clique em uma palavra para ir até ela.'}
          </p>
          {!demo && (
            <button className="btn" onClick={upload}>
              Adicionar narração
            </button>
          )}
        </div>
      </div>
    )
  if (!phrases.length)
    return (
      <div className="dock-body">
        <div className="dock-empty">
          <AudioLines size={20} />
          <b>
            {running
              ? 'Ouvindo a narração…'
              : stale
                ? 'A narração mudou'
                : 'Falas ainda não sincronizadas'}
          </b>
          <p>
            {running
              ? 'Pode continuar trabalhando. Isso leva por volta da duração do áudio.'
              : 'O Whisper deste Mac ouve a gravação e marca o tempo de cada palavra. O áudio não sai do computador.'}
          </p>
          {error && (
            <p role="alert" className="notes-error">
              {error}
            </p>
          )}
          <button className="btn" onClick={sync} disabled={running}>
            {running && <LoaderCircle className="working" />}
            {running ? 'Sincronizando' : stale ? 'Sincronizar de novo' : 'Sincronizar falas'}
          </button>
        </div>
      </div>
    )
  return (
    <div className="dock-body">
      <div className="dock-tools">
        <input
          type="search"
          className="dock-search"
          placeholder="Buscar nas falas"
          aria-label="Buscar nas falas"
          value={q}
          onChange={(e) => query(e.target.value)}
        />
        <button
          className="square"
          title="Sincronizar de novo"
          aria-label="Sincronizar de novo"
          onClick={sync}
          disabled={running}
        >
          <RefreshCw size={14} className={running ? 'working' : ''} />
        </button>
      </div>
      {error && (
        <p role="alert" className="notes-error">
          {error}
        </p>
      )}
      <div className="dock-scroll speech" ref={list}>
        {phrases.map((p, i) => {
          if (wanted && !normal(p.text).includes(wanted)) return null
          const words = p.words?.length ? p.words : [p]
          return (
            <div className="phrase" key={i} data-now={i === current && now < p.end + 0.4}>
              <button className="phrase-time" onClick={() => go(p.start)}>
                {timestamp(Math.ceil(p.start * t.fps - 1e-6), t.fps, false)}
              </button>
              <p>
                {words.map((w, j) => (
                  <Fragment key={j}>
                    <button data-said={w.start <= now && now < w.end} onClick={() => go(w.start)}>
                      {w.text}
                    </button>{' '}
                  </Fragment>
                ))}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
