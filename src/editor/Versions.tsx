import { useEffect, useRef, useState } from 'react'
import { Download, GitCompare, History, LoaderCircle, X } from 'lucide-react'
import { api, useStudio } from '../model'
import { Modal, Path } from '../ui'
import { Preview } from './Preview'
import { bound, clips, timestamp, type Manifest, type Transport } from './playback'

type Version = {
  id: string
  name: string
  seconds: number
  fps: number
  createdAt: string
  format: string
  revision: string
  movie?: { path: string; mode: string; bytes: number; reused: number; mixed?: boolean }
}
type Job = { state: 'running' | 'failed' | 'done'; id: string; message: string; fraction: number }
type HistoryData = { versions: Version[]; job: Job | null }
export type Archived = { version: Version; m: Manifest }
const none = () => {}

// The archived copy, on the same instant and clock as the current one.
export function Before({
  version,
  m,
  t,
  zoom,
  close,
}: { t: Transport; zoom: number; close: () => void } & Archived) {
  const total = Math.ceil(version.seconds * m.fps - 1e-6)
  const frame = bound(Math.round((t.frame / t.fps) * m.fps), 0, total - 1)
  const items = clips(m.scenes, m.fps, total)
  return (
    <Preview
      manifest={m}
      clips={items}
      current={items.findIndex((c) => frame >= c.first && frame < c.end)}
      format={version.format}
      t={{ ...t, frame, fps: m.fps, total, playing: t.playing && frame < total - 1 }}
      files={none}
      refresh={close}
      onStill={none}
      loading={false}
      zoom={zoom}
      serial={0}
    />
  )
}

const when = (s: string) =>
  new Date(s).toLocaleString('pt-BR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

export function useVersions(id: string, t: Transport, m: Manifest | undefined, format: string) {
  const route = 'versions/' + id
  const [history, update] = useState<HistoryData>({ versions: [], job: null })
  const [error, warn] = useState('')
  const [exporting, modal] = useState(false)
  const [name, rename] = useState('')
  const [before, compare] = useState<Archived | null>(null)
  const [busy, wait] = useState(false)
  const { notify } = useStudio()
  const { versions, job } = history
  const running = job?.state === 'running'
  const matching = (v: Version) =>
    v.revision === m?.revision &&
    v.format === format &&
    v.seconds === t.seconds &&
    (!m.tracks.length || !v.movie || v.movie.mixed === true)
  // Time left, from the pace seen since this page began to follow the export.
  const pace = useRef<{ id: string; at: number; from: number } | null>(null)
  if (!running) pace.current = null
  else if (pace.current?.id !== job.id) pace.current = { id: job.id, at: Date.now(), from: job.fraction }
  const done = running && pace.current ? job.fraction - pace.current.from : 0
  const left =
    done > 0.03 && pace.current
      ? (((1 - job!.fraction) / done) * (Date.now() - pace.current.at)) / 1000
      : null
  const ready = versions.find((v) => matching(v) && v.movie)
  useEffect(() => {
    if (id === 'demo') return
    let alive = true,
      timer = 0
    async function read() {
      try {
        const info = await api<HistoryData>(route)
        if (!alive) return
        update(info)
        if (info.job?.state === 'running') timer = window.setTimeout(read, 1300)
      } catch (e) {
        if (alive) warn((e as Error).message)
      }
    }
    if (!busy) void read()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [exporting, id, busy, running, m?.revision])
  async function save(label: string, reuse = true) {
    if (!m || !t.ready) throw Error('Aguarde a prévia e a narração.')
    const version = await api<Version>(route, 'POST', {
      name: label,
      seconds: t.seconds,
      revision: m.revision,
      reuse,
    })
    update(await api<HistoryData>(route))
    return version
  }
  async function act(fn: () => Promise<void>) {
    wait(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const open = (v: Version) =>
    act(async () => {
      if (before?.version.id === v.id) return compare(null)
      compare({
        version: v,
        m: await api<Manifest>('preview/' + id + '/versions/' + v.id + '/manifest'),
      })
    })
  const link = (v: Version) => '/api/' + route + '/' + v.id + '/movie'
  const failure = error && (
    <p role="alert" className="notes-error">
      {error}
    </p>
  )
  return {
    snapshot: () => save('Antes das correções'),
    before,
    versions,
    open,
    close: () => compare(null),
    exportButton: id !== 'demo' && (
      <button
        className="btn primary"
        aria-label="Exportar"
        disabled={!m?.scenes.length}
        onClick={() => {
          t.pause()
          warn('')
          modal(true)
        }}
      >
        {running ? <LoaderCircle className="working" /> : <Download />}
        {running ? Math.floor(job.fraction * 100) + '%' : 'Exportar'}
      </button>
    ),
    panel: (
      <div className="dock-body">
        {id === 'demo' ? (
          <div className="dock-empty">
            <History size={20} />
            <b>Versões ficam nos seus vídeos</b>
            <p>A demonstração não guarda histórico.</p>
          </div>
        ) : (
          <>
            <form
              className="dock-tools"
              onSubmit={(e) => {
                e.preventDefault()
                void act(async () => {
                  await save(name, false)
                  rename('')
                  notify('Versão salva.')
                })
              }}
            >
              <input
                className="dock-search"
                aria-label="Nome da versão"
                maxLength={120}
                placeholder={'Versão ' + (versions.length + 1)}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button className="btn" disabled={!m?.scenes.length || !t.ready || busy}>
                Salvar versão
              </button>
            </form>
            {failure}
            <div className="dock-scroll">
              {!versions.length && (
                <div className="dock-empty">
                  <History size={20} />
                  <b>Nenhuma versão guardada</b>
                  <p>
                    O estúdio guarda uma cópia sempre que você copia as correções. Depois compare o antes
                    e o depois no mesmo quadro.
                  </p>
                </div>
              )}
              {versions.map((v) => (
                <div className="version-row" key={v.id} data-active={before?.version.id === v.id}>
                  <div>
                    <strong>{v.name}</strong>
                    <small>
                      {when(v.createdAt)}
                      {matching(v) ? ', igual à atual' : ''}
                    </small>
                  </div>
                  {v.movie && (
                    <a
                      className="square"
                      href={link(v)}
                      download="motion-studio.mp4"
                      title="Baixar MP4"
                      aria-label={'Baixar MP4 de ' + v.name}
                    >
                      <Download size={14} />
                    </a>
                  )}
                  <button
                    className="btn"
                    disabled={busy}
                    aria-pressed={before?.version.id === v.id}
                    onClick={() => void open(v)}
                  >
                    {before?.version.id === v.id ? <X size={14} /> : <GitCompare size={14} />}
                    {before?.version.id === v.id ? 'Encerrar' : 'Comparar'}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    ),
    dialog: exporting && (
      <Modal title="Exportar vídeo" dismiss={() => modal(false)}>
        <div className="review-modal">
          <h2>Exportar vídeo</h2>
          <dl className="export-facts">
            <dt>Formato</dt>
            <dd>
              {format}, {t.fps} fps
            </dd>
            <dt>Duração</dt>
            <dd>{timestamp(t.total, t.fps, false)}</dd>
            <dt>Som</dt>
            <dd>
              {[
                t.embedded ? 'Áudio original do MP4' : t.voice && 'Narração',
                t.tracks.some((c) => c.kind === 'music') && 'Música',
                t.tracks.some((c) => c.kind === 'effect') && 'Efeitos',
              ]
                .filter(Boolean)
                .join(', ') || 'Sem som'}
            </dd>
          </dl>
          <p>As notas ficam fora do MP4. Silenciar uma faixa na prévia não muda a exportação.</p>
          {running && (
            <>
              <progress value={job.fraction} max={1} />
              <p role="status">
                {job.message}, {Math.floor(job.fraction * 100)}%
                {left !== null &&
                  (left < 60
                    ? '. Falta menos de um minuto.'
                    : '. Faltam cerca de ' + Math.ceil(left / 60) + ' min.')}
              </p>
            </>
          )}
          {job?.state === 'failed' && (
            <div className="notes-error" role="alert">
              {job.message}
            </div>
          )}
          {ready?.movie ? (
            <>
              <strong>
                MP4 verificado, {(ready.movie.bytes / 1e6).toFixed(1).replace('.', ',')} MB
              </strong>
              <p>
                {ready.movie.mode === 'copy'
                  ? 'Cópia idêntica ao arquivo original.'
                  : ready.movie.mode === 'remux'
                    ? 'Imagem preservada sem recodificação.'
                    : ready.movie.reused
                      ? 'H.264. Cenas sem mudança foram reaproveitadas: ' + ready.movie.reused + '.'
                      : 'H.264.'}
              </p>
              <Path path={ready.movie.path} />
              <a className="btn primary" href={link(ready)} download="motion-studio.mp4">
                <Download size={15} />
                Baixar MP4
              </a>
            </>
          ) : (
            <button
              className="btn primary"
              disabled={busy || running || !m?.scenes.length || !t.ready}
              onClick={() =>
                void act(async () => {
                  const version = await save('Exportação')
                  const job = await api<Job>(route + '/' + version.id + '/export', 'POST', {})
                  update((prev) => ({ ...prev, job }))
                })
              }
            >
              <Download />
              Exportar MP4
            </button>
          )}
          {failure}
        </div>
      </Modal>
    ),
  }
}
