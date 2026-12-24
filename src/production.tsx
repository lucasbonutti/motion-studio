import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Circle,
  Copy,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { api, clock, useStudio, type Channel, type Video } from './model'
import { Modal, Path } from './ui'
import { proportion } from './film'
import { markSent, onStoryboard, type Board, type Sample } from './pulse'
import { AnnotationLayer, markedFrame, type Mark, type Tool } from './editor/AnnotationLayer'
import type { Note } from './editor/Notes'

type Identity = { starterPath: string; skillPath: string; identity: string; version: string | null }
function useProduction<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  const writing = useRef(false)
  const refresh = useCallback(async () => {
    if (writing.current || document.hidden) return
    const id = ++request.current
    try {
      const result = await api<T>(path)
      if (id === request.current) {
        setData(result)
        fail('')
      }
    } catch (e) {
      if (id === request.current) fail((e as Error).message)
    }
  }, [path])
  useEffect(() => {
    void refresh()
    const timer = setInterval(refresh, 4000)
    window.addEventListener('focus', refresh)
    return () => {
      request.current++
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  async function save(body: object) {
    writing.current = true
    setBusy(true)
    request.current++
    try {
      const updated = await api<T>(path, 'POST', body)
      setData(updated)
      fail('')
      return updated
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  return { data, error, busy, save, refresh }
}

async function copy(text: string, notify: (message: string) => void) {
  try {
    await navigator.clipboard.writeText(text)
    notify('Pedido copiado. Cole em uma conversa nova.')
    return true
  } catch {
    return window.prompt('Copie o pedido para uma conversa nova', text) !== null
  }
}

function TextDialog({
  title,
  description,
  value,
  path,
  busy,
  exit,
  save,
}: {
  title: string
  description: string
  value: string
  path: string
  busy: boolean
  exit: () => void
  save: (value: string) => Promise<void>
}) {
  const [error, fail] = useState('')
  return (
    <Modal title={title} wide dismiss={exit} locked={busy}>
      <form
        className="form ms-production-dialog"
        onSubmit={async (e) => {
          e.preventDefault()
          const text = String(new FormData(e.currentTarget).get('content') ?? '')
          try {
            await save(text)
            exit()
          } catch (err) {
            fail((err as Error).message)
          }
        }}
      >
        <h2>{title}</h2>
        <label>
          {description}
          <textarea
            data-focus
            rows={10}
            name="content"
            aria-label={title}
            defaultValue={value}
            maxLength={150000}
          />
        </label>
        <Path path={path} />
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={exit} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Request({ text, path, label }: { text: string; path: string; label: string }) {
  return (
    <details className="ms-request">
      <summary>
        <ChevronRight size={15} />
        Ver pedido e pasta
      </summary>
      <p>{text}</p>
      <small>{label}</small>
      <Path path={path} />
    </details>
  )
}

export function ChannelProduction({ channel }: { channel: Channel }) {
  const { notify } = useStudio()
  const { data, busy, error, save } = useProduction<Identity>('production/' + channel.id)
  const [edit, setEdit] = useState<Identity>()
  if (!data)
    return error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : null
  const prompt =
    'Vamos definir a identidade do canal “' +
    channel.name +
    '” em ' +
    channel.language +
    '. Use a skill “' +
    data.starterPath +
    '” nesta conversa dedicada. ' +
    (channel.description ? channel.description + '\n' : '') +
    'Com minha aprovação, registre a identidade em “' +
    data.skillPath +
    '”.'
  return (
    <section className="ms-identity" aria-label="Identidade do canal">
      <div className="ms-identity-copy">
        <h2>{data.identity ? 'Identidade definida' : 'Este canal ainda não tem identidade'}</h2>
        <p>
          {data.identity
            ? 'Todo vídeo novo do canal parte dela.'
            : 'Copie o pedido, cole em uma conversa nova e explore a direção visual com o agente. Só o que você aprovar fica guardado.'}
        </p>
        <Request text={prompt} path={data.skillPath} label="Skill do canal" />
      </div>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => setEdit(data)}>
          {data.identity ? 'Ver identidade' : 'Definir identidade'}
        </button>
        <button
          className={'btn' + (data.identity ? '' : ' primary')}
          disabled={busy || !!error}
          onClick={async () => {
            try {
              if (data.version === null) await save({ action: 'prepare' })
              await copy(prompt, notify)
            } catch (e) {
              notify((e as Error).message)
            }
          }}
        >
          <Copy />
          Copiar pedido de identidade
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {edit && (
        <TextDialog
          title="Identidade do canal"
          description="O que deve tornar este canal reconhecível em qualquer vídeo?"
          value={edit.identity}
          path={edit.skillPath}
          busy={busy}
          exit={() => setEdit(undefined)}
          save={async (text) => {
            await save({ action: 'identity', text, version: edit.version })
            notify('Identidade salva na skill do canal.')
          }}
        />
      )}
    </section>
  )
}

const pens = [
  ['circle', 'Circular', Circle],
  ['arrow', 'Desenhar seta', ArrowUpRight],
  ['pen', 'Desenho livre', Pencil],
  ['pin', 'Marcar ponto', MapPin],
] as const

type Comments = {
  list: Note[]
  refresh: () => Promise<Note[]>
  add: (sample: Sample, index: number, text: string, mark: Mark | null) => Promise<void>
  change: (note: Note, status: Note['status']) => Promise<void>
}
// Same review file as the player. Each storyboard image counts as one frame at 1 fps.
function useComments(path: string, revision: string): Comments {
  const [list, set] = useState<Note[]>([])
  const keep = (data: { notes: Note[] }) => {
    const current = data.notes.filter((n) => n.status !== 'deleted' && onStoryboard(n))
    set(current)
    return current
  }
  useEffect(() => {
    let alive = true
    api<{ notes: Note[] }>('review/' + path)
      .then((data) => alive && keep(data))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [path])
  return {
    list,
    refresh: async () => keep(await api('review/' + path)),
    add: async (sample, index, text, mark) => {
      const image = await photograph(sample.src).catch(() => undefined)
      keep(
        await api('review/' + path, 'POST', {
          frame: index,
          endFrame: null,
          fps: 1,
          scene: 'Storyboard',
          src: 'storyboard/' + sample.name,
          revision,
          text,
          mark,
          ...(image && { image }),
        }),
      )
    },
    change: async (note, status) => {
      keep(await api('review/' + path + '/' + note.id, 'PATCH', { status }))
    },
  }
}
async function photograph(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.naturalWidth * scale)
  canvas.height = Math.round(image.naturalHeight * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.9)
}

function SampleDialog({
  images,
  index,
  comments,
  exit,
}: {
  images: Sample[]
  index: number
  comments: Comments
  exit: () => void
}) {
  const [current, select] = useState(index)
  const [text, write] = useState('')
  const [mark, draw] = useState<Mark | null>(null)
  const [tool, choose] = useState<Tool>('circle')
  const [shown, show] = useState('')
  const [shape, setShape] = useState(9 / 16)
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  const { notify } = useStudio()
  const frame = images[current]
  const dirty = !!text.trim() || !!mark
  const here = comments.list.filter((n) => n.src === 'storyboard/' + frame.name)
  const move = (n: number) => {
    if (dirty) return notify('Salve ou limpe o comentário deste quadro antes de trocar.')
    show('')
    select((i) => (i + n + images.length) % images.length)
  }
  async function act(job: () => Promise<void>) {
    work(true)
    fail('')
    try {
      await job()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  const save = () =>
    act(async () => {
      await comments.add(frame, current, text.trim(), mark)
      write('')
      draw(null)
    })
  return (
    <Modal wide title="Quadro do storyboard" dismiss={exit} locked={busy}>
      <div
        className="ms-frame"
        onKeyDown={(e) => {
          if ((e.target as Element).matches('textarea')) return
          if (e.key === 'ArrowRight') move(1)
          if (e.key === 'ArrowLeft') move(-1)
        }}
      >
        <div className="ms-frame-view">
          <div className="ms-frame-plane" style={{ '--shape': shape } as CSSProperties}>
            <img
              src={frame.src}
              alt={frame.name}
              draggable={false}
              onLoad={(e) => setShape(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
            />
            <AnnotationLayer
              key={frame.src}
              frame={current}
              inspection={{
                tool,
                mark: mark ?? here.find((n) => n.id === shown)?.mark ?? null,
                onMark: (value) => {
                  show('')
                  draw(value)
                },
                onImage: () => {},
                capture: 0,
              }}
            />
          </div>
        </div>
        <div className="ms-frame-side">
          <div className="row ms-frame-nav">
            <button className="square" aria-label="Quadro anterior" data-focus onClick={() => move(-1)}>
              <ArrowLeft />
            </button>
            <span>
              Quadro {current + 1} de {images.length}
            </span>
            <button className="square" aria-label="Próximo quadro" onClick={() => move(1)}>
              <ArrowRight />
            </button>
          </div>
          <form
            className="note-composer"
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim() && !busy) void save()
            }}
          >
            <div className="note-tools">
              {pens.map(([kind, name, Symbol]) => (
                <button
                  type="button"
                  key={kind}
                  aria-label={name}
                  title={name}
                  aria-pressed={tool === kind}
                  onClick={() => choose(kind)}
                >
                  <Symbol size={17} />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              maxLength={5000}
              value={text}
              aria-label="Comentário do quadro"
              placeholder="O que você quer mudar neste quadro?"
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  if (text.trim() && !busy) void save()
                }
              }}
            />
            <div className="note-actions">
              {dirty && (
                <button
                  type="button"
                  onClick={() => {
                    write('')
                    draw(null)
                  }}
                >
                  Limpar
                </button>
              )}
              <button className="btn primary" disabled={!text.trim() || busy}>
                Salvar comentário
              </button>
            </div>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="ms-comments">
            {here.map((n) => (
              <article key={n.id} className={'note-card ' + n.status} data-active={shown === n.id}>
                <button className="note-read" onClick={() => show(shown === n.id ? '' : n.id)}>
                  <span className="note-message">{n.text}</span>
                </button>
                <div className="note-foot">
                  <span className="note-state">{n.status === 'approved' ? 'Resolvido' : 'Aberto'}</span>
                  <span className="spacer" />
                  <button
                    disabled={busy}
                    onClick={() =>
                      act(() => comments.change(n, n.status === 'approved' ? 'pending' : 'approved'))
                    }
                  >
                    {n.status === 'approved' ? 'Reabrir' : 'Resolver'}
                  </button>
                  <button
                    disabled={busy}
                    aria-label="Excluir comentário"
                    title="Excluir comentário"
                    onClick={() => {
                      if (confirm('Excluir este comentário?'))
                        void act(() => comments.change(n, 'deleted'))
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function videoPrompt(channel: Channel, video: Video, data: Board, voice: boolean, fixes: string[] = []) {
  const approved = !!data.approvedAt
  const revising = !approved && fixes.length > 0
  const work = approved
    ? 'Parta da amostra aprovada em storyboard/. Veja o resultado, refine o que precisar e entregue os arquivos-fonte e a prévia em preview/video.mp4. Se preferir uma prévia interativa, veja “' +
      data.previewGuide +
      '”.'
    : revising
      ? 'Atualize as imagens numeradas em storyboard/ e preserve os quadros que não comentei. Aguarde minha aprovação antes de animar.'
      : 'Salve algumas imagens numeradas em storyboard/ (PNG, JPG, WebP ou AVIF). Aguarde minha aprovação antes de animar.'
  const identity = data.hasIdentity ? 'Use apenas a skill deste canal em “' + data.skillPath + '”. ' : ''
  const script = data.script.trim() ? 'Siga roteiro.txt. ' : ''
  return [
    (approved
      ? 'Crie por código, sem framework de vídeo, um motion graphics'
      : revising
        ? 'Refine o storyboard do motion graphics'
        : 'Crie uma amostra em storyboard para o motion graphics') +
      ' “' +
      video.title +
      '” em ' +
      channel.language +
      ', formato ' +
      video.format +
      (voice
        ? '. A narração em preview/ define o tempo. Preserve a gravação.'
        : ', cerca de ' + video.duration + ' s.'),
    video.description,
    'Quero uma peça autoral de portfólio, visualmente extraordinária. Surpreenda-me. A direção de arte é toda sua.',
    identity + 'Consulte referências ou vídeos anteriores só se eu os indicar.',
    'Trabalhe em “' + data.workspace + '”. ' + script + work,
    approved &&
      'Se eu disser “isto” ou “aqui” no chat, revisao/agora.json mostra o que estou vendo no editor.',
    ...(fixes.length
      ? [approved ? 'Aplique também estes comentários na animação.' : 'Meus comentários:', ...fixes]
      : []),
  ]
    .filter(Boolean)
    .join('\n')
}

export type ScriptDraft = { text: string; version: string | null }

export function VideoProduction({
  channel,
  video,
  draft,
  setDraft,
  watchable,
  view: page,
  go,
}: {
  channel: Channel
  video: Video
  draft: ScriptDraft | null
  setDraft: (draft: ScriptDraft | null) => void
  watchable: boolean
  view: 'storyboard' | 'script'
  go: (view: 'storyboard') => void
}) {
  const { notify } = useStudio()
  const path = channel.id + '/' + video.id
  const { data, busy, error, refresh, save } = useProduction<Board>('production/' + path)
  const comments = useComments(path, data?.revision ?? '')
  const [view, select] = useState<{ revision: string; index: number }>()
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [voice, setVoice] = useState(false)
  useEffect(() => {
    let active = true
    api<{ narration: string | null }>('preview/' + path + '/manifest')
      .then((m) => {
        if (active) setVoice(!!m.narration)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [path])
  if (!data)
    return error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : null
  const board = data
  const { images, approvedAt } = board
  const ready = images.every((image) => loaded[image.src])
  const broken = images.some((image) => loaded[image.src] === false)
  const open = comments.list.filter((n) => n.status === 'pending')
  const revising = !approvedAt && images.length > 0 && open.length > 0
  const fixes = open.map(
    (n) =>
      n.src +
      (n.image ? ', captura em revisao/' + n.id + (n.mark ? '-marcada' : '') + '.jpg' : '') +
      '\n' +
      n.text,
  )
  const prompt = videoPrompt(channel, video, board, voice, fixes)
  async function copyRequest() {
    try {
      const [latest, preview, notes] = await Promise.all([
        save({ action: 'prepare' }),
        api<{ narration: string | null; revision: string }>('preview/' + path + '/manifest'),
        comments.refresh(),
      ])
      setVoice(!!preview.narration)
      if (
        !!preview.narration !== voice ||
        latest.approvedAt !== board.approvedAt ||
        latest.revision !== board.revision ||
        latest.scriptVersion !== board.scriptVersion ||
        latest.hasIdentity !== board.hasIdentity ||
        JSON.stringify(notes) !== JSON.stringify(comments.list)
      ) {
        notify('Os arquivos mudaram. Confira a versão atual antes de copiar.')
        return
      }
      for (const note of open) {
        if (!note.image || !note.mark) continue
        await api('review/' + path + '/' + note.id + '/marked', 'POST', {
          image: await markedFrame(note.image, note.mark),
        })
      }
      if (!(await copy(videoPrompt(channel, video, latest, voice, fixes), notify))) return
      if (latest.approvedAt) markSent(path, 'preview', preview.revision)
      else markSent(path, 'board', latest.revision)
    } catch (e) {
      notify((e as Error).message)
    }
  }
  async function decide() {
    try {
      await save({ action: approvedAt ? 'reopen' : 'approve', revision: board.revision })
      notify(
        approvedAt ? 'Storyboard reaberto.' : 'Storyboard aprovado. O pedido de produção está pronto.',
      )
    } catch (e) {
      notify((e as Error).message)
      void refresh()
    }
  }
  const copyFirst = !watchable && (!images.length || !!approvedAt || revising)
  if (page === 'script')
    return (
      <ScriptPane
        draft={draft}
        setDraft={setDraft}
        board={board}
        busy={busy}
        save={async (text) => {
          const first = !board.script.trim()
          if (!draft) return
          await save({ action: 'script', text, version: draft.version })
          setDraft(null)
          notify('Roteiro salvo neste vídeo.')
          if (first && !watchable) go('storyboard')
        }}
      />
    )
  return (
    <section className="ms-production" aria-label="Storyboard">
      <div className="ms-bar">
        <span className="turn" data-turn={approvedAt ? 'done' : images.length ? 'you' : undefined}>
          {approvedAt
            ? 'Storyboard aprovado'
            : images.length
              ? 'Esperando sua aprovação'
              : 'Nenhuma imagem ainda'}
        </span>
        <button
          className="square"
          onClick={refresh}
          disabled={busy}
          title="Atualizar storyboard"
          aria-label="Atualizar storyboard"
        >
          <RefreshCw size={14} />
        </button>
        <span className="spacer" />
        <button
          className={'btn' + (copyFirst ? ' primary' : '')}
          onClick={copyRequest}
          disabled={busy || !!error}
          title="Copia o pedido. Cole em uma conversa nova."
        >
          <Copy />
          {approvedAt
            ? 'Copiar pedido de produção'
            : revising
              ? 'Copiar comentários (' + open.length + ')'
              : 'Copiar pedido de storyboard'}
        </button>
        {images.length > 0 && (
          <button
            disabled={busy || !!error || (!approvedAt && !ready)}
            onClick={decide}
            className={'btn' + (approvedAt || revising ? '' : ' primary')}
          >
            {approvedAt ? <RotateCcw /> : <Check />}
            {approvedAt ? 'Reabrir storyboard' : 'Aprovar storyboard'}
          </button>
        )}
      </div>
      <div className="ms-scroll">
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {board.changed && (
          <p role="status" className="ms-changed">
            As imagens mudaram desde a aprovação. Revise a nova amostra.
          </p>
        )}
        {broken && (
          <p className="error" role="alert">
            Uma imagem não pôde ser exibida. Confira o arquivo do storyboard.
          </p>
        )}
        {images.length > 0 ? (
          <div className="ms-samples" style={{ '--ratio': proportion(video.format) } as CSSProperties}>
            {images.map((image, i) => {
              const comments = open.filter((n) => n.src === 'storyboard/' + image.name).length
              return (
                <button
                  key={image.src}
                  title="Ampliar e comentar"
                  onClick={() => select({ revision: board.revision, index: i })}
                >
                  <span className="ms-shot">
                    <img
                      src={image.src}
                      alt={'Quadro ' + (i + 1) + ', ' + image.name}
                      onLoad={() => setLoaded((prev) => ({ ...prev, [image.src]: true }))}
                      onError={() => setLoaded((prev) => ({ ...prev, [image.src]: false }))}
                    />
                    {!!comments && <span className="count">{comments}</span>}
                  </span>
                  <span className="ms-number">{i + 1}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="dock-empty">
            <b>{watchable ? 'Este vídeo foi direto para a prévia' : 'Aqui entra a amostra das cenas'}</b>
            <p>
              {watchable
                ? 'Se quiser discutir a imagem antes de mudar o vídeo, peça um storyboard ao agente.'
                : 'Copie o pedido e cole em uma conversa nova. As imagens aparecem conforme o agente as salva, e você comenta quadro a quadro antes de aprovar a animação.'}
            </p>
          </div>
        )}
        <Request text={prompt} path={board.folder} label="Pasta das amostras" />
      </div>
      {view && view.revision === board.revision && images[view.index] && (
        <SampleDialog
          images={images}
          index={view.index}
          comments={comments}
          exit={() => select(undefined)}
        />
      )}
    </section>
  )
}

function ScriptPane({
  board,
  draft,
  setDraft,
  busy,
  save,
}: {
  board: Board
  draft: ScriptDraft | null
  setDraft: (draft: ScriptDraft | null) => void
  busy: boolean
  save: (text: string) => Promise<void>
}) {
  const text = draft?.text ?? board.script
  const conflict = !!draft && draft.version !== board.scriptVersion && text !== board.script
  const write = (value: string) =>
    setDraft(
      value === board.script
        ? null
        : { text: value, version: draft ? draft.version : board.scriptVersion },
    )
  const [error, fail] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const words = text.trim() ? text.trim().split(/\s+/).length : 0
  const dirty = text !== board.script
  async function load(source?: File) {
    if (!source) return
    fail('')
    try {
      if (source.size > 1024 * 1024) throw Error('Use um arquivo de texto de até 1 MB.')
      const contents = await source.text()
      if (!contents.trim() || contents.includes('\0') || contents.includes('\uFFFD'))
        throw Error('Escolha um texto UTF-8 em TXT ou Markdown.')
      write(contents)
    } catch (err) {
      fail((err as Error).message)
    }
  }
  return (
    <form
      className="ms-production"
      aria-label="Roteiro do vídeo"
      onSubmit={(e) => {
        e.preventDefault()
        fail('')
        save(text).catch((err) => fail((err as Error).message))
      }}
    >
      <div className="ms-bar">
        <span className="turn">
          {words
            ? words + ' palavras, cerca de ' + clock(Math.round((words / 155) * 60)) + ' de narração'
            : 'Cole o roteiro aprovado'}
        </span>
        <span className="spacer" />
        {error && (
          <span className="notes-error" role="alert">
            {error}
          </span>
        )}
        {conflict && (
          <>
            <span className="notes-error" role="alert">
              O arquivo mudou. Seu rascunho foi mantido.
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft(null)
                fail('')
              }}
            >
              Descartar rascunho e ler arquivo
            </button>
          </>
        )}
        <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
          Carregar arquivo
        </button>
        <button className="btn primary" disabled={!dirty || busy || conflict}>
          {dirty || !words ? 'Salvar roteiro' : 'Salvo'}
        </button>
        <input
          ref={file}
          hidden
          type="file"
          accept=".txt,.md,text/plain,text/markdown"
          onChange={(e) => {
            void load(e.currentTarget.files?.[0])
            e.currentTarget.value = ''
          }}
        />
      </div>
      <textarea
        className="ms-script"
        readOnly={busy}
        aria-label="Roteiro"
        placeholder="O texto que será narrado."
        maxLength={150000}
        value={text}
        onChange={(e) => write(e.target.value)}
      />
    </form>
  )
}
