import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Grid3x3,
  Keyboard,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PencilLine,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react'
import {
  active,
  api,
  channelUrl,
  statuses,
  statusLabels,
  useLocal,
  useStudio,
  videoUrl,
  type Channel,
  type Video,
} from '../model'
import { Modal } from '../ui'
import { VideoProduction, type ScriptDraft } from '../production'
import type { Board } from '../pulse'
import { Preview } from './Preview'
import { Timeline, maxZoom, type View } from './Timeline'
import { bound, clips, timestamp, useManifest, usePlayback } from './playback'
import { Composer, NotesPanel, tools, useReviews } from './Notes'
import { usePointer } from './pointer'
import { SpeechPanel, useSpeech } from './Speech'
import { FilesPanel, LayersPanel, ScenesPanel } from './Side'
import { Before, useVersions } from './Versions'
import { Icon, TransportBar, cut } from './Transport'
import { moments, usePhotos, withImages } from './photos'
import './editor.css'

const keys: [string, [string, string][]][] = [
  [
    'Reproduzir',
    [
      ['Espaço', 'Reproduzir ou pausar'],
      ['←  →', 'Um quadro'],
      ['⇧ ←  →', 'Dez quadros'],
      ['↑  ↓', 'Corte anterior ou próximo'],
      ['Home  End', 'Início ou fim'],
      ['M', 'Silenciar tudo'],
      ['F', 'Só a prévia'],
    ],
  ],
  [
    'Anotar',
    [
      ['V', 'Selecionar elemento'],
      ['C', 'Circular'],
      ['A', 'Seta'],
      ['D', 'Desenho livre'],
      ['P', 'Ponto'],
      ['N', 'Nota sobre o quadro todo'],
      ['Enter', 'Salvar a nota'],
    ],
  ],
  [
    'Timeline',
    [
      ['I  O', 'Entrada e saída do trecho'],
      ['L', 'Repetir'],
      ['X', 'Limpar o trecho'],
      ['⇧ arrastar', 'Marcar um trecho e repetir'],
      ['Duplo clique', 'Repetir a cena'],
      ['+  −  0', 'Zoom e ver tudo'],
      ['⌘ rolar', 'Zoom no cursor'],
      ['S', 'Ímã'],
    ],
  ],
  [
    'Ver',
    [
      ['G', 'Guias'],
      ['H', 'Área segura'],
      ['Esc', 'Cancelar, sair ou encerrar'],
    ],
  ],
]
type Tab = 'preview' | 'storyboard' | 'script'
type Page = { channel?: Channel; video?: Video; open?: string }

// At zero the timeline is as tall as its tracks, so the picture gets the rest.
const sizes = { left: 264, right: 316, bottom: 0 }
const start = {
  ...sizes,
  showLeft: true,
  showRight: true,
  showBottom: true,
  leftTab: 'scenes',
  rightTab: 'notes',
  snap: true,
  guide: false,
  safe: false,
}
type Layout = typeof start

function Splitter({
  side,
  value,
  set,
}: {
  side: keyof typeof sizes
  value: number
  set: (n: number) => void
}) {
  const from = useRef<{ at: number; value: number } | null>(null)
  const vertical = side === 'bottom'
  const way = side === 'left' ? 1 : -1
  const clamp = (n: number) =>
    bound(Math.round(n), vertical ? 120 : 200, vertical ? innerHeight * 0.62 : innerWidth * 0.36)
  const at = (e: PointerEvent) => (vertical ? e.clientY : e.clientX)
  const now = (el: Element) => value || (el.nextElementSibling as HTMLElement).offsetHeight
  return (
    <div
      className={'splitter ' + (vertical ? 'row' : 'column')}
      role="separator"
      tabIndex={0}
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-label={
        { left: 'Largura da esquerda', right: 'Largura da direita', bottom: 'Altura da timeline' }[side]
      }
      aria-valuenow={value || undefined}
      title="Arraste para ajustar. Duplo clique volta ao padrão."
      onDoubleClick={() => set(sizes[side])}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { at: at(e), value: now(e.currentTarget) }
      }}
      onPointerMove={(e) => {
        if (from.current) set(clamp(from.current.value + way * (at(e) - from.current.at)))
      }}
      onLostPointerCapture={() => (from.current = null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[e.key]
        if (!step) return
        e.stopPropagation()
        e.preventDefault()
        set(clamp(now(e.currentTarget) + way * step))
      }}
    />
  )
}

function Tabs<T extends string>({
  items,
  value,
  set,
  children,
}: {
  items: [T, string, number?][]
  value: T
  set: (t: T) => void
  children?: ReactNode
}) {
  return (
    <div className="dock-tabs">
      <div role="tablist">
        {items.map(([key, name, count]) => (
          <button
            key={key}
            role="tab"
            aria-label={name}
            aria-selected={value === key}
            onClick={() => set(key)}
          >
            {name}
            {!!count && <span className="count">{count}</span>}
          </button>
        ))}
      </div>
      {children}
    </div>
  )
}

export function ReviewEditor({ channel, video, open }: Page) {
  const { channelsPath, refresh: reread, notify, open: overlay } = useStudio()
  const demo = !video || !channel
  const id = demo ? 'demo' : channel.id + '/' + video.id
  const path = demo
    ? channelsPath.replace(/channels$/, 'demo')
    : channelsPath + '/' + video.path + '/preview'
  const title = video?.title ?? 'Saturno'
  const format = video?.format ?? '9:16'
  const [layout, setLayout] = useLocal<Layout>('editor.layout', start)
  const look = { ...start, ...layout }
  const arrange = useCallback(
    (part: Partial<Layout>) => setLayout((prev) => ({ ...start, ...prev, ...part })),
    [setLayout],
  )
  const { data: m, issue, refresh, reload } = useManifest(id)
  const t = usePlayback(id, m, m?.nativeDuration ?? video?.duration ?? 24)
  const [stills, add] = useState<{ version?: string; map: Record<number, string> }>({ map: {} })
  const items = useMemo(
    () =>
      clips(m?.scenes ?? [], t.fps, t.total).map((clip) => ({
        ...clip,
        still: stills.version === m?.revision ? stills.map[clip.index] : undefined,
      })),
    [m, t.fps, t.total, stills],
  )
  function onStill(index: number, image: string) {
    add((store) => ({
      version: m?.revision,
      map: { ...(store.version === m?.revision ? store.map : {}), [index]: image },
    }))
  }
  const current = items.findIndex((c) => t.frame >= c.first && t.frame < c.end)
  const versions = useVersions(id, t, m, format)
  const { before } = versions
  const [wipe, setWipe] = useState(false)
  const [split, divide] = useState(50)
  const [scriptDraft, setScriptDraft] = useState<ScriptDraft | null>(null)

  const [tab, show] = useState<Tab | null>(
    demo ? 'preview' : open === 'storyboard' ? 'storyboard' : open === 'roteiro' ? 'script' : null,
  )
  // Without a chosen tab, open where the work is.
  useEffect(() => {
    if (tab || (!m && !issue)) return
    if (m?.scenes.length || issue) return show('preview')
    let alive = true
    api<Board>('production/' + id)
      .then((b) => alive && show(b.images.length ? 'storyboard' : 'script'))
      .catch(() => alive && show('preview'))
    return () => {
      alive = false
    }
  }, [tab, m, issue, id])
  const watching = tab === 'preview' || tab === null

  const review = useReviews({
    id,
    t,
    items,
    revision: m?.revision ?? 'sem-previa',
    snapshot: versions.snapshot,
    enabled: watching && !(before && wipe),
    onOpen: () => arrange({ showRight: true, rightTab: 'notes' }),
  })
  usePointer(id, t, review, watching && !!m?.scenes.length)
  const speech = useSpeech(id, m)

  const size = useMemo<[number, number]>(
    () => (format === '9:16' ? [1080, 1920] : format === '16:9' ? [1920, 1080] : [1080, 1080]),
    [format],
  )
  const ratio = size[0] / size[1]
  const [zoom, setZoom] = useState(1)
  const view = { zoom, snap: look.snap }
  const change = useCallback(
    (v: Partial<View>) => {
      if (v.zoom !== undefined) setZoom(v.zoom)
      if (v.snap !== undefined) arrange({ snap: v.snap })
    },
    [arrange],
  )
  // Closer zoom asks for more frames. Doubling keeps the ones already photographed.
  const density = (ratio < 1 ? 40 : 20) * 2 ** Math.min(2, Math.floor(Math.log2(zoom)))
  const plan = useMemo(() => moments(items, t.total, density), [items, t.total, density])
  const idle = t.ready && !t.playing && !review.draft && !before && watching
  const { photos, host } = usePhotos(m, plan, size, idle)
  const shots = useMemo(() => withImages(plan, photos, m), [plan, photos, m])

  const [help, setHelp] = useState(false)
  const [focus, setFocus] = useState(false)
  const [magnify, enlarge] = useState(1)
  const [failed, fail] = useState('')
  const [uploading, send] = useState(false)
  const [busy, spin] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const upload = () => {
    t.pause()
    input.current?.click()
  }
  const update = () => {
    spin(true)
    refresh()
    setTimeout(() => spin(false), 700)
  }
  const showFiles = () => arrange({ showLeft: true, leftTab: 'files' })
  const prevRevision = useRef('')
  const [updated, saved] = useState(false)
  useEffect(() => {
    if (!m || m.revision === prevRevision.current) return
    const had = !!prevRevision.current
    prevRevision.current = m.revision
    if (had) {
      saved(true)
      const timer = setTimeout(() => saved(false), 2400)
      return () => clearTimeout(timer)
    }
  }, [m])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector('dialog[open]') ||
        (e.target as Element)?.matches?.('input:not([type=range]), select, textarea, [contenteditable]')
      )
        return
      const k = e.key.toLowerCase()
      if (!watching) return
      const tool = tools.find((x) => x[3].toLowerCase() === k)
      if (tool) {
        t.pause()
        review.choose(tool[0])
        return e.preventDefault()
      }
      switch (k) {
        case ' ':
        case 'k':
          if (!e.repeat) t.toggle()
          break
        case 'arrowright':
          t.step(e.shiftKey ? 10 : 1)
          break
        case 'arrowleft':
          t.step(e.shiftKey ? -10 : -1)
          break
        case 'arrowup':
          cut(t, items, -1)
          break
        case 'arrowdown':
          cut(t, items, 1)
          break
        case 'home':
          t.jump(0)
          break
        case 'end':
          t.jump(t.last)
          break
        case 'i':
          t.setIn()
          break
        case 'o':
          t.setOut()
          break
        case 'l':
          t.toggleLoop()
          break
        case 'x':
          t.clear()
          break
        case 'n':
          if (!e.repeat) review.begin()
          break
        case 'm':
          t.mute(!t.muted)
          break
        case 's':
          change({ snap: !look.snap })
          break
        case 'g':
          arrange({ guide: !look.guide })
          break
        case 'h':
          arrange({ safe: !look.safe })
          break
        case '+':
        case '=':
          setZoom(Math.min(maxZoom, zoom * 1.6))
          break
        case '-':
          setZoom(Math.max(1, zoom / 1.6))
          break
        case '0':
          setZoom(1)
          break
        case 'f':
          enlarge(1)
          setFocus(!focus)
          break
        case '?':
          t.pause()
          setHelp(true)
          break
        case 'escape':
          if (review.draft) review.cancel()
          else if (focus) setFocus(false)
          else if (before) versions.close()
          else review.deselect()
          break
        default:
          return
      }
      e.preventDefault()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  async function addVoice(file: File) {
    if (demo || uploading) return
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!['wav', 'mp3', 'm4a', 'ogg'].includes(ext) || file.size > 200 * 1024 * 1024) {
      fail('Envie uma narração de até 200 MB em WAV, MP3, M4A ou OGG.')
      return
    }
    send(true)
    fail('')
    try {
      const res = await fetch('/api/voice/' + id + '?ext=' + ext, {
        method: 'POST',
        body: file,
        headers: { 'Content-Type': 'application/octet-stream' },
      })
      if (!res.ok) throw Error((await res.json()).error)
      notify('Narração adicionada. Ela agora define o tempo do vídeo.')
      refresh()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      send(false)
    }
  }
  async function setStatus(status: string) {
    if (demo) return
    try {
      await api('channels/' + id.replace('/', '/videos/'), 'PATCH', { status })
      await reread()
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const notice = issue || failed || t.error
  const siblings = channel ? active(channel.videos) : []
  const docked = watching && !focus
  const overlays = (
    <>
      {look.guide && (
        <div className="guides">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {look.safe && (
        <div
          className={'safe ' + (ratio < 1 ? 'vertical' : '')}
          title="Área livre de botões e legendas"
        />
      )}
    </>
  )
  const pane = (
    <div className="pane" data-current key="now">
      {before && <span className="pane-name">Agora</span>}
      <Preview
        inspection={before && wipe ? undefined : review.inspection}
        onStill={onStill}
        manifest={m}
        clips={items}
        current={current}
        format={format}
        t={t}
        overlay={overlays}
        files={showFiles}
        refresh={update}
        loading={!m && !issue}
        zoom={magnify}
        serial={reload}
      />
    </div>
  )
  return (
    <div
      className={'review-editor' + (focus ? ' focus-mode' : '') + (before ? ' comparing' : '')}
      data-frame={t.frame}
      data-playing={t.playing}
      style={
        {
          '--left': look.left + 'px',
          '--right': look.right + 'px',
          '--bottom': look.bottom ? look.bottom + 'px' : 'auto',
        } as CSSProperties
      }
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        const file = e.dataTransfer.files[0]
        if (!file) return
        e.preventDefault()
        if (m?.narration) fail('Este vídeo já tem narração. Para trocar, substitua o arquivo na pasta.')
        else void addVoice(file)
      }}
    >
      <header className="review-bar">
        <a
          className="square"
          href={channel ? channelUrl(channel) : '#/home'}
          aria-label="Voltar"
          title={channel ? 'Voltar para ' + channel.name : 'Voltar'}
        >
          <ArrowLeft size={17} />
        </a>
        <div className="review-name">
          <span>{channel?.name ?? 'Demonstração'}</span>
          <i>/</i>
          <h1>
            {siblings.length > 1 && video && channel ? (
              <select
                className="plain-select"
                aria-label="Trocar de vídeo"
                value={video.id}
                onChange={(e) => {
                  const next = channel.videos.find((v) => v.id === e.target.value)
                  if (next) location.hash = videoUrl(channel, next)
                }}
              >
                {(siblings.includes(video) ? siblings : [video, ...siblings]).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </select>
            ) : (
              title
            )}
          </h1>
          {video && channel && (
            <Icon
              label="Editar dados do vídeo"
              action={() => overlay({ kind: 'video', channel, video })}
            >
              <PencilLine size={14} />
            </Icon>
          )}
        </div>
        {video && (
          <select
            className="plain-select stage-select"
            aria-label="Etapa"
            title="Etapa do vídeo"
            value={video.status}
            onChange={(e) => void setStatus(e.target.value)}
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabels[s]}
              </option>
            ))}
          </select>
        )}
        <div className={'live-badge' + (issue ? ' broken' : updated ? ' fresh' : '')} role="status">
          <i />
          {issue ? 'Verifique a prévia' : updated ? 'Prévia atualizada' : 'Ao vivo'}
        </div>
        <span className="spacer" />
        <div className="facts">
          <span>{format}</span>
          <span>{t.fps} fps</span>
          <span>{timestamp(t.total, t.fps, false)}</span>
          {t.embedded && <span>Áudio do MP4</span>}
        </div>
        <div className="panel-toggles" hidden={!watching}>
          <Icon
            label="Painel esquerdo"
            on={look.showLeft}
            action={() => arrange({ showLeft: !look.showLeft })}
          >
            <PanelLeft size={16} />
          </Icon>
          <Icon
            label="Timeline"
            on={look.showBottom}
            action={() => arrange({ showBottom: !look.showBottom })}
          >
            <PanelBottom size={16} />
          </Icon>
          <Icon
            label="Painel direito"
            on={look.showRight}
            action={() => arrange({ showRight: !look.showRight })}
          >
            <PanelRight size={16} />
          </Icon>
        </div>
        <Icon
          label="Atalhos"
          shortcut="?"
          action={() => {
            t.pause()
            setHelp(true)
          }}
        >
          <Keyboard size={16} />
        </Icon>
        {versions.exportButton}
      </header>
      <input
        type="file"
        hidden
        ref={input}
        accept=".wav,.mp3,.m4a,.ogg"
        aria-label="Arquivo de narração"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void addVoice(f)
        }}
      />
      {(notice || uploading) && (
        <div className="review-warning" role="alert">
          <AlertCircle size={14} />
          {uploading ? 'Salvando a narração neste vídeo…' : notice}
          {failed && (
            <button aria-label="Fechar aviso" onClick={() => fail('')}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
      <div className="docks">
        {docked && look.showLeft && (
          <>
            <aside className="dock left" aria-label="Conteúdo do vídeo">
              <Tabs
                value={look.leftTab}
                set={(leftTab) => arrange({ leftTab })}
                items={[
                  ['scenes', 'Cenas'],
                  ['speech', 'Falas'],
                  ['files', 'Arquivos'],
                ]}
              />
              {look.leftTab === 'speech' ? (
                <SpeechPanel speech={speech} t={t} upload={upload} demo={demo} />
              ) : look.leftTab === 'files' ? (
                <FilesPanel m={m} path={path} voice={!!t.voice} upload={demo ? undefined : upload} />
              ) : (
                <ScenesPanel
                  items={items}
                  shots={shots}
                  current={current}
                  t={t}
                  r={review}
                  ratio={ratio}
                />
              )}
            </aside>
            <Splitter side="left" value={look.left} set={(left) => arrange({ left })} />
          </>
        )}
        <main className="dock centre">
          {!focus && (
            <Tabs
              value={tab ?? 'preview'}
              set={(next) => {
                t.pause()
                show(next)
              }}
              items={
                demo
                  ? [['preview', 'Prévia']]
                  : [
                      ['preview', 'Prévia'],
                      ['storyboard', 'Storyboard'],
                      ['script', 'Roteiro'],
                    ]
              }
            >
              <span className="spacer" />
              {watching && (
                <>
                  {versions.versions.length > 0 && !before && (
                    <button
                      className="text-button"
                      title="Ver o antes e o depois no mesmo quadro"
                      onClick={() => void versions.open(versions.versions[0])}
                    >
                      Comparar com a última versão
                    </button>
                  )}
                  <select
                    className="plain-select"
                    value={magnify}
                    aria-label="Ampliar imagem"
                    title="Ampliar imagem"
                    onChange={(e) => {
                      enlarge(Number(e.target.value))
                      e.target.blur()
                    }}
                  >
                    {[1, 1.5, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? 'Ajustar' : String(n).replace('.', ',') + '×'}
                      </option>
                    ))}
                  </select>
                  <Icon
                    label="Guias"
                    shortcut="G"
                    on={look.guide}
                    action={() => arrange({ guide: !look.guide })}
                  >
                    <Grid3x3 size={15} />
                  </Icon>
                  <Icon
                    label="Área segura"
                    shortcut="H"
                    on={look.safe}
                    action={() => arrange({ safe: !look.safe })}
                  >
                    <Smartphone size={15} />
                  </Icon>
                  <Icon label="Recarregar prévia" action={update}>
                    <RefreshCw size={14} className={busy ? 'working' : ''} />
                  </Icon>
                </>
              )}
            </Tabs>
          )}
          {!watching && video && channel && (
            <VideoProduction
              key={tab}
              draft={scriptDraft}
              setDraft={setScriptDraft}
              view={tab === 'script' ? 'script' : 'storyboard'}
              channel={channel}
              video={video}
              watchable={!!m?.scenes.length}
              go={show}
            />
          )}
          <div className="watch-area" hidden={!watching}>
            <div className={'review-stage' + (before ? (wipe ? ' wipe' : ' side') : '')} ref={stage}>
              {before && (
                <div
                  className="pane before"
                  key="before"
                  style={wipe ? { clipPath: 'inset(0 ' + (100 - split) + '% 0 0)' } : undefined}
                >
                  <span className="pane-name">{before.version.name}</span>
                  <Before {...before} t={t} zoom={magnify} close={versions.close} />
                </div>
              )}
              {pane}
              {before && wipe && (
                <input
                  type="range"
                  className="wipe-range"
                  aria-label="Posição da cortina"
                  min={0}
                  max={100}
                  step={0.1}
                  value={split}
                  style={{ '--split': split + '%' } as CSSProperties}
                  onChange={(e) => divide(Number(e.target.value))}
                />
              )}
              {before && (
                <div className="compare-bar">
                  <div className="segmented">
                    <button aria-pressed={!wipe} onClick={() => setWipe(false)}>
                      Lado a lado
                    </button>
                    <button aria-pressed={wipe} onClick={() => setWipe(true)}>
                      Cortina
                    </button>
                  </div>
                  <Icon label="Encerrar comparação" shortcut="Esc" action={versions.close}>
                    <X size={15} />
                  </Icon>
                </div>
              )}
              {!focus && !!items.length && !(before && wipe) && (
                <div className="tool-rail" role="toolbar" aria-label="Ferramentas de anotação">
                  {tools.map(([type, name, Symbol, key]) => (
                    <Icon
                      key={type}
                      label={name}
                      shortcut={key}
                      on={review.tool === type}
                      action={() => {
                        t.pause()
                        review.choose(type)
                      }}
                    >
                      <Symbol size={16} />
                    </Icon>
                  ))}
                </div>
              )}
              {review.draft && (
                <Composer
                  key={review.editing}
                  r={review}
                  t={t}
                  stage={stage}
                  place={[t.frame, magnify, !!before].join()}
                />
              )}
            </div>
            <TransportBar
              t={t}
              items={items}
              focus={focus}
              toggleFocus={() => {
                enlarge(1)
                setFocus(!focus)
              }}
            />
            {focus && (
              <input
                type="range"
                className="focus-ruler"
                min="0"
                max={t.last}
                value={t.frame}
                aria-label="Quadro da prévia"
                onChange={(e) => t.jump(Number(e.target.value))}
              />
            )}
          </div>
        </main>
        {docked && look.showRight && (
          <>
            <Splitter side="right" value={look.right} set={(right) => arrange({ right })} />
            <aside className="dock right" aria-label="Revisão">
              <Tabs
                value={look.rightTab}
                set={(rightTab) => arrange({ rightTab })}
                items={[
                  ['notes', 'Notas', review.pending],
                  ['layers', 'Camadas'],
                  ['versions', 'Versões'],
                ]}
              />
              {look.rightTab === 'layers' ? (
                <LayersPanel r={review} t={t} clip={items[current]} size={size} />
              ) : look.rightTab === 'versions' ? (
                versions.panel
              ) : (
                <NotesPanel r={review} t={t} revision={m?.revision ?? ''} />
              )}
            </aside>
          </>
        )}
      </div>
      {docked && look.showBottom && (
        <>
          <Splitter side="bottom" value={look.bottom} set={(bottom) => arrange({ bottom })} />
          <section className="dock deck" aria-label="Timeline">
            <Timeline
              shots={shots}
              notes={review.notes}
              selected={review.selected}
              onNote={review.pick}
              clips={items}
              current={current}
              t={t}
              demo={demo}
              ratio={ratio}
              phrases={speech.phrases}
              upload={upload}
              view={view}
              change={change}
            />
          </section>
        </>
      )}
      <div className="darkroom" ref={host} aria-hidden="true" />
      {versions.dialog}
      {help && (
        <Modal title="Atalhos" dismiss={() => setHelp(false)} wide>
          <div className="shortcuts">
            <h2>Atalhos</h2>
            {keys.map(([name, list]) => (
              <section key={name}>
                <h3>{name}</h3>
                {list.map(([k, description]) => (
                  <div key={k}>
                    {description}
                    <kbd>{k}</kbd>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
