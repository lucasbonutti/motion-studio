import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  Circle,
  Copy,
  MapPin,
  MessageSquare,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Trash2,
  X,
} from 'lucide-react'
import { api, useStudio } from '../model'
import { Modal } from '../ui'
import { markSent, onStoryboard } from '../pulse'
import { timestamp, type Clip, type Transport } from './playback'
import { MarkGraphic, markedFrame, type Inspection, type Mark, type Tool } from './AnnotationLayer'

type Target = {
  frame: number
  endFrame: number | null
  fps: number
  revision: string
  scene: string
  src: string
}
export type Note = Target & {
  id: string
  updatedAt?: string
  text: string
  status: 'pending' | 'revised' | 'approved' | 'deleted'
  mark: Mark | null
  image?: string
}
type Collection = { notes: Note[]; path: string }
type Draft = Target & { text: string; mark: Mark | null; image?: string }
export const tools = [
  ['element', 'Selecionar elemento', MousePointer2, 'V'],
  ['circle', 'Circular', Circle, 'C'],
  ['arrow', 'Desenhar seta', ArrowUpRight, 'A'],
  ['pen', 'Desenho livre', Pencil, 'D'],
  ['pin', 'Marcar ponto', MapPin, 'P'],
] as const
const drawn = {
  element: 'Elemento',
  circle: 'Área circulada',
  arrow: 'Seta',
  pen: 'Desenho',
  pin: 'Ponto no quadro',
}
const states = {
  pending: 'Aberta',
  revised: 'Para conferir',
  approved: 'Aprovada',
  deleted: 'Excluída',
}
const time = (n: Target) =>
  timestamp(n.frame, n.fps) + (n.endFrame !== null ? ' a ' + timestamp(n.endFrame, n.fps) : '')
export const frameOf = (n: Target, fps: number) => Math.round((n.frame * fps) / n.fps)
function target(t: Transport, clip: Clip | undefined, revision: string): Target {
  return {
    frame: t.frame,
    endFrame: null,
    fps: t.fps,
    scene: clip?.title || 'Narração',
    src: clip?.src || 'Narração',
    revision,
  }
}
function request(notes: Note[], path: string, shots: Map<string, string>, skill?: string) {
  const title = path.split('/revisao/')[0]
  const details = notes.map((n, i) => {
    const m = n.mark
    const area = m?.points.length
      ? ' · ' +
        (m.label || drawn[m.kind]) +
        (m.selector ? ' ' + m.selector : '') +
        ' · ' +
        m.points
          .filter((_, j) => j === 0 || j === m.points.length - 1)
          .map(([x, y]) => (100 * x).toFixed(1) + '%, ' + (100 * y).toFixed(1) + '%')
          .join(' → ')
      : ''
    const capture = shots.get(n.id) || (n.image && n.id + '.jpg')
    return (
      i +
      1 +
      '. ' +
      time(n) +
      ' (' +
      n.fps +
      ' fps) · ' +
      n.scene +
      ' · ' +
      n.src +
      area +
      (capture ? ' · revisao/' + capture : '') +
      '\n' +
      n.text
    )
  })
  return [
    'Revise estes pontos do vídeo em “' +
      title +
      '”. ' +
      (skill ? 'Use a identidade em “' + skill + '”. ' : '') +
      'Preserve a narração e o que já aprovei. Consulte referências ou vídeos anteriores só se eu os indicar. Veja o resultado, refine e atualize a prévia. Deixe as aprovações comigo.',
    'Veja as capturas indicadas abaixo. Tempos em minutos, segundos e quadros. Traçados completos em “' +
      path +
      '” com origem no canto superior esquerdo.',
    ...details,
    'Se eu disser “isto” ou “aqui” no chat, revisao/agora.json mostra o que estou vendo no editor.',
  ].join('\n\n')
}

export function useReviews({
  id,
  t,
  items,
  revision,
  snapshot,
  enabled,
  onOpen,
}: {
  id: string
  t: Transport
  items: Clip[]
  revision: string
  snapshot: () => Promise<unknown>
  enabled: boolean
  onOpen: () => void
}) {
  const { notify } = useStudio()
  const demo = id === 'demo'
  const [all, set] = useState<Collection>({ notes: [], path: '' })
  const [busy, work] = useState(false)
  const [error, warn] = useState('')
  const [selected, select] = useState('')
  const [tool, choose] = useState<Tool>('element')
  const [draft, compose] = useState<Draft | null>(null)
  const [editing, edit] = useState('')
  const [capture, shoot] = useState({ key: '', serial: 0 })
  const [photo, keep] = useState({ key: '', jpeg: '' })
  const [hint, hover] = useState<Mark | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const route = 'review/' + id
  const changed = useRef(0)
  const storage = 'studio.saturno.notes'
  // The agent may update notas.json while the editor is open.
  useEffect(() => {
    if (demo) {
      try {
        set({ path: '', notes: JSON.parse(localStorage.getItem(storage) ?? '[]') })
      } catch {}
      return
    }
    let alive = true
    async function load() {
      if (document.hidden) return
      const key = changed.current
      try {
        const info = await api<Collection>(route)
        if (alive && key === changed.current)
          set((prev) => (JSON.stringify(prev) === JSON.stringify(info) ? prev : info))
      } catch (e) {
        if (alive) warn((e as Error).message)
      }
    }
    void load()
    const timer = setInterval(load, 4000)
    window.addEventListener('focus', load)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [route])
  const notes = all.notes
    .filter((n) => n.status !== 'deleted' && !onStoryboard(n))
    .sort((a, b) => a.frame / a.fps - b.frame / b.fps)
  const pending = notes.filter((n) => n.status === 'pending')
  const active = notes.find((n) => n.id === selected)
  const clipAt = (frame: number) => items.find((v) => frame >= v.first && frame < v.end)
  const clip = clipAt(t.frame)
  const here = target(t, clip, revision)
  const sameFrame = (n: Target) => frameOf(n, t.fps) === t.frame
  const stale = !!draft && draft.revision !== revision
  const attached = !!draft && !stale && sameFrame(draft)
  const canDraw = enabled && !t.playing && !!clip && !editing
  const captureKey = enabled && !t.playing && clip ? revision + '/' + t.frame + '/' + clip.src : ''
  useEffect(() => {
    if (!captureKey) return
    const timer = setTimeout(() => shoot((n) => ({ key: captureKey, serial: n.serial + 1 })), 90)
    return () => clearTimeout(timer)
  }, [captureKey])
  const jpeg = photo.key === captureKey ? photo.jpeg : ''
  useEffect(() => {
    if (jpeg && draft && !editing && attached && draft.revision === revision && draft.image !== jpeg)
      compose({ ...draft, image: jpeg })
  }, [jpeg, draft])
  // Moving on without writing anything simply drops the mark.
  useEffect(() => {
    if (draft && !editing && !draft.text.trim() && (t.playing || !attached)) compose(null)
  }, [t.playing, t.frame, stale])
  const inspection: Inspection = {
    tool: canDraw ? tool : null,
    mark: t.playing
      ? null
      : draft
        ? attached
          ? draft.mark
          : null
        : active && active.revision === revision && sameFrame(active)
          ? active.mark
          : null,
    hint: t.playing ? null : hint,
    onMark: (mark) => {
      if (!canDraw || !mark) return
      if (draft?.text.trim() && !attached) {
        notify('Salve ou cancele a nota em andamento.')
        return
      }
      select('')
      warn('')
      compose({ ...(attached ? draft! : here), text: draft?.text ?? '', mark })
      input.current?.focus()
    },
    onImage: (jpeg) => keep({ key: captureKey, jpeg }),
    capture: captureKey === capture.key ? capture.serial : 0,
  }
  function cancel() {
    compose(null)
    edit('')
    warn('')
  }
  function begin() {
    t.pause()
    select('')
    warn('')
    if (draft) t.jump(frameOf(draft, t.fps))
    else compose({ ...here, mark: null, text: '' })
    input.current?.focus()
  }
  function pick(n: Note) {
    if (draft?.text.trim()) {
      notify('Salve ou cancele a nota em andamento.')
      return false
    }
    cancel()
    select(n.id)
    onOpen()
    t.jump(frameOf(n, t.fps))
    if (n.endFrame !== null) {
      t.markIn(Math.min(t.last, frameOf(n, t.fps)))
      t.markOut(Math.min(t.last, Math.round((n.endFrame * t.fps) / n.fps)))
      t.repeat(true)
    }
    return true
  }
  const hasInterval = t.pointIn !== null && t.pointOut !== null && t.pointOut > t.pointIn
  function toggleInterval() {
    if (!draft || stale) return
    const whole = draft.endFrame === null
    const start = whole ? t.pointIn! : draft.frame
    t.jump(start)
    compose({
      ...target(t, clipAt(start), revision),
      frame: start,
      endFrame: whole ? t.pointOut : null,
      text: draft.text,
      mark: draft.frame === start ? draft.mark : null,
      image: draft.frame === start ? draft.image : undefined,
    })
  }
  async function commit(data: Partial<Note>, noteId = '') {
    if (busy) return
    work(true)
    warn('')
    changed.current++
    try {
      let result: Collection
      if (demo) {
        const notes = noteId
          ? all.notes.map((n) => (n.id === noteId ? { ...n, ...data } : n))
          : [...all.notes, { ...data, status: 'pending', id: crypto.randomUUID() } as Note]
        result = { notes, path: '' }
        localStorage.setItem(storage, JSON.stringify(notes.filter((n) => n.status !== 'deleted')))
      } else
        result = await api<Collection>(
          route + (noteId ? '/' + noteId : ''),
          noteId ? 'PATCH' : 'POST',
          data,
        )
      set(result)
      if (!noteId || editing === noteId) {
        select(noteId || result.notes.find((n) => !all.notes.some((p) => p.id === n.id))?.id || '')
        cancel()
        onOpen()
      }
      if (data.status === 'deleted') {
        select('')
        notify('Nota excluída.')
      }
    } catch (e) {
      warn((e as Error).message)
    } finally {
      work(false)
      changed.current++
    }
  }
  function save() {
    if (!draft?.text.trim() || busy) return
    if (editing) return void commit({ text: draft.text.trim() }, editing)
    void commit({ ...draft, text: draft.text.trim() })
  }
  async function copy() {
    work(true)
    warn('')
    try {
      if (items.length) await snapshot()
      const identity = await api<{ identity: string; skillPath: string }>(
        'production/' + id.split('/')[0],
      ).catch(() => null)
      const shots = new Map<string, string>()
      for (const note of pending) {
        if (!note.mark || !note.image) continue
        try {
          const image = await markedFrame(note.image, note.mark)
          const result = await api<{ name: string }>(route + '/' + note.id + '/marked', 'POST', {
            image,
          })
          shots.set(note.id, result.name)
        } catch {
          // The original and the vector markup remain useful without a flattened copy.
          warn(
            'Alguma captura ficou sem o desenho integrado. O pedido inclui as coordenadas e os traçados originais.',
          )
        }
      }
      const brief = request(
        pending,
        all.path,
        shots,
        identity?.identity ? identity.skillPath : undefined,
      )
      try {
        await navigator.clipboard.writeText(brief)
        markSent(id, 'preview', revision)
        notify('Pedido copiado. Cole em uma conversa nova.')
      } catch {
        window.prompt('Copie para o chat', brief)
      }
    } catch (e) {
      warn('Não foi possível guardar a versão atual. ' + (e as Error).message)
    } finally {
      work(false)
    }
  }
  return {
    demo,
    notes,
    pending: pending.length,
    selected,
    draft,
    editing,
    attached,
    stale,
    busy,
    error,
    tool,
    choose,
    canDraw,
    inspection,
    hasInterval,
    input,
    jpeg,
    here,
    hover,
    write: (text: string) => draft && compose({ ...draft, text }),
    clearMark: () => draft && compose({ ...draft, mark: null }),
    begin,
    pick,
    cancel,
    save,
    commit,
    copy,
    toggleInterval,
    edit: (n: Note) => {
      if (!pick(n)) return
      edit(n.id)
      compose(n)
    },
    deselect: () => select(''),
  }
}
export type Reviews = ReturnType<typeof useReviews>

// Sits beside the image whenever there is room, at the height of what was marked.
export function Composer({
  r,
  t,
  stage,
  place,
}: {
  r: Reviews
  t: Transport
  stage: RefObject<HTMLDivElement | null>
  place: string
}) {
  const box = useRef<HTMLFormElement>(null)
  const [pos, move] = useState<{ left: number; top: number }>()
  const draft = r.draft!
  const mark = r.attached ? draft.mark : null
  useLayoutEffect(() => {
    const host = stage.current!
    const card = box.current!
    const update = () => {
      const plane = host.querySelector('[data-current] .preview-plane')?.getBoundingClientRect()
      const area = host.getBoundingClientRect()
      const w = card.offsetWidth
      const h = card.offsetHeight
      if (!plane) return move({ left: area.width - w - 12, top: 12 })
      const xs = mark ? mark.points.map((p) => p[0]) : [1]
      const ys = mark ? mark.points.map((p) => p[1]) : [0]
      const right = plane.left - area.left + plane.width * Math.max(...xs)
      const left = plane.left - area.left + plane.width * Math.min(...xs)
      const edge = plane.right - area.left
      const middle = plane.top - area.top + (plane.height * (Math.min(...ys) + Math.max(...ys))) / 2
      let x = edge + 14
      if (x + w > area.width - 8) x = right + 14
      if (x + w > area.width - 8) x = left - 14 - w
      if (x < 8) x = area.width - w - 8
      move({ left: x, top: Math.max(8, Math.min(area.height - h - 8, middle - 34)) })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(host)
    observer.observe(card)
    return () => observer.disconnect()
  }, [mark, place, stage])
  useEffect(() => r.input.current?.focus(), [])
  return (
    <form
      ref={box}
      className="note-composer"
      style={pos ?? { opacity: 0 }}
      onSubmit={(e) => {
        e.preventDefault()
        r.save()
      }}
    >
      <div className="composer-head">
        <button type="button" onClick={() => t.jump(frameOf(draft, t.fps))} title="Ir para este quadro">
          {time(draft)}
        </button>
        {!r.editing && !r.stale && (r.hasInterval || draft.endFrame !== null) && (
          <button
            type="button"
            className="interval-choice"
            aria-pressed={draft.endFrame !== null}
            onClick={r.toggleInterval}
          >
            Trecho inteiro
          </button>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="square"
          aria-label="Cancelar"
          title="Cancelar (Esc)"
          onClick={r.cancel}
        >
          <X size={14} />
        </button>
      </div>
      {r.stale && (
        <p className="note-hint" role="status">
          A prévia mudou. Esta nota pertence à versão anterior.
        </p>
      )}
      {draft.mark && (
        <div className="note-hint">
          <span title={draft.mark.selector}>{draft.mark.label || drawn[draft.mark.kind]}</span>
          {!r.editing && (
            <button type="button" title="Tirar a marca" aria-label="Tirar a marca" onClick={r.clearMark}>
              <X size={13} />
            </button>
          )}
        </div>
      )}
      <textarea
        ref={r.input}
        placeholder="O que você quer mudar?"
        aria-label="Comentário de direção"
        rows={3}
        maxLength={5000}
        value={draft.text}
        onChange={(e) => r.write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            r.save()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            r.cancel()
          }
        }}
      />
      {r.error && (
        <p role="alert" className="notes-error">
          {r.error}
        </p>
      )}
      <div className="note-actions">
        <small>⇧ Enter pula linha</small>
        <button className="btn primary" disabled={!draft.text.trim() || r.busy}>
          Salvar
        </button>
      </div>
    </form>
  )
}

const filters = [
  ['active', 'Abertas'],
  ['approved', 'Aprovadas'],
  ['all', 'Todas'],
] as const

export function NotesPanel({ r, t, revision }: { r: Reviews; t: Transport; revision: string }) {
  const [filter, filterBy] = useState<(typeof filters)[number][0]>('active')
  const [photo, view] = useState<Note | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const { notes, selected } = r
  const inside = (n: Note, kind: string) =>
    kind === 'all' || (kind === 'approved') === (n.status === 'approved')
  const visible = notes.filter((n) => inside(n, filter))
  useEffect(() => {
    const note = notes.find((n) => n.id === selected)
    if (note && !inside(note, filter)) filterBy('all')
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <section className="dock-body notes-panel" aria-label="Notas de direção">
      <div className="dock-tools">
        <div className="segmented">
          {filters.map(([k, name]) => (
            <button key={k} aria-label={name} aria-pressed={k === filter} onClick={() => filterBy(k)}>
              {name}
              <span>{notes.filter((n) => inside(n, k)).length}</span>
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button
          className="square"
          title="Nova nota neste quadro (N)"
          aria-label="Nova nota"
          onClick={r.begin}
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="dock-scroll" ref={list}>
        {!visible.length && (
          <div className="dock-empty">
            <MessageSquare size={20} />
            <b>{notes.length ? 'Nenhuma nota aqui' : 'Nenhuma nota ainda'}</b>
            <p>
              Pause e clique em qualquer coisa na imagem, ou circule e desenhe com as ferramentas ao lado
              dela. Escreva o que mudar e aperte Enter.
            </p>
          </div>
        )}
        {visible.map((n) => (
          <article className={'note-card ' + n.status} key={n.id} data-active={selected === n.id}>
            <button className="note-read" onClick={() => r.pick(n)}>
              <span className="note-number">{notes.indexOf(n) + 1}</span>
              <span className="note-body">
                <span className="note-time">
                  {time(n)}
                  <small>{states[n.status]}</small>
                </span>
                <span className="note-message">{n.text}</span>
                <span className="note-meta">
                  {n.scene}
                  {n.mark?.label ? ', ' + n.mark.label : ''}
                  {n.revision !== revision ? ' (versão anterior)' : ''}
                </span>
              </span>
            </button>
            {n.image && (
              <button
                title="Ver quadro anotado"
                aria-label="Ver quadro anotado"
                className="note-shot"
                onClick={() => {
                  t.pause()
                  view(n)
                }}
              >
                <img src={n.image} alt="" />
                {n.mark && <MarkGraphic mark={n.mark} />}
              </button>
            )}
            <div className="note-foot">
              {n.status !== 'approved' && (
                <button
                  className="approve-note"
                  disabled={r.busy}
                  onClick={() => void r.commit({ status: 'approved' }, n.id)}
                >
                  <Check size={13} />
                  Aprovar
                </button>
              )}
              {n.status !== 'pending' && (
                <button disabled={r.busy} onClick={() => void r.commit({ status: 'pending' }, n.id)}>
                  <Redo2 size={13} />
                  Reabrir
                </button>
              )}
              <span className="spacer" />
              {n.status === 'pending' && (
                <>
                  <button
                    disabled={r.busy}
                    title="Marcar como corrigida"
                    aria-label="Marcar como corrigida"
                    onClick={() => void r.commit({ status: 'revised' }, n.id)}
                  >
                    <CheckCheck size={14} />
                  </button>
                  <button
                    title="Editar nota"
                    aria-label="Editar nota"
                    disabled={r.busy}
                    onClick={() => r.edit(n)}
                  >
                    <Pencil size={13} />
                  </button>
                </>
              )}
              <button
                disabled={r.busy || !!r.editing}
                title="Excluir nota"
                aria-label="Excluir nota"
                onClick={() => {
                  if (confirm('Excluir esta nota?')) void r.commit({ status: 'deleted' }, n.id)
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </article>
        ))}
      </div>
      {r.error && !r.draft && (
        <p role="alert" className="notes-error">
          {r.error}
        </p>
      )}
      <div className="dock-foot">
        {r.demo ? (
          <p>As notas da demonstração ficam só neste navegador.</p>
        ) : (
          <button
            className={'btn' + (r.pending ? ' strong' : '')}
            disabled={r.busy || !r.pending}
            onClick={r.copy}
            title="Guarda uma versão da prévia e copia o pedido para colar no chat"
          >
            <Copy size={14} />
            Copiar correções{r.pending ? ' (' + r.pending + ')' : ''}
          </button>
        )}
      </div>
      {photo && (
        <Modal title="Quadro anotado" dismiss={() => view(null)} wide>
          <div className="note-photo">
            <h2>
              {photo.scene}, {time(photo)}
            </h2>
            <div>
              <img src={photo.image} alt="Quadro original" />
              {photo.mark && <MarkGraphic mark={photo.mark} />}
            </div>
            <p>{photo.text}</p>
          </div>
        </Modal>
      )}
    </section>
  )
}
