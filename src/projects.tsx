import { useState, type FormEvent, type CSSProperties } from 'react'
import { ChannelProduction } from './production'
import {
  Archive,
  ArchiveRestore,
  Check,
  Clapperboard,
  FolderOpen,
  MoreHorizontal,
  PencilLine,
  Plus,
} from 'lucide-react'
import {
  active,
  api,
  channelUrl,
  count,
  match,
  statuses,
  statusLabels,
  useStudio,
  videoUrl,
  type Editor,
  type Channel,
  type Video,
} from './model'
import { Empty, FieldSearch, Modal, Path, Select } from './ui'
import { VideoCard, useShots } from './film'
import { itemId, usePulses, type Pulse } from './pulse'

const colors = ['#ff6a36', '#ffc44e', '#a6e471', '#2bd1b0', '#5da6ff', '#9584ff', '#e48bfd', '#ff657c']
const tint = (c: string) => ({ '--tint': c }) as CSSProperties
const iconText = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => Array.from(p)[0])
    .join('')
    .toLocaleUpperCase()
export function ChannelBadge({ channel }: { channel: Channel }) {
  return (
    <span className="channel-badge" style={tint(channel.color)}>
      {iconText(channel.name)}
    </span>
  )
}
function endpoint(c: Channel, v?: Video) {
  return 'channels/' + c.id + (v ? '/videos/' + v.id : '')
}
export function ProjectForm({ editor }: { editor: Editor }) {
  const studio = useStudio()
  const isChannel = editor.kind === 'channel'
  const [targetId, setTarget] = useState(editor.channel?.id)
  const available = active(studio.channels)
  const target = available.find((c) => c.id === targetId) ?? editor.channel
  const current = isChannel ? editor.channel : editor.video
  const [color, setColor] = useState(
    (isChannel && editor.channel?.color) || colors[studio.channels.length % colors.length],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = (current ? 'Editar ' : 'Novo ') + (isChannel ? 'canal' : 'vídeo')
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    setError('')
    try {
      if (isChannel) {
        const result = await api<Channel>(
          editor.channel ? endpoint(editor.channel) : 'channels',
          current ? 'PATCH' : 'POST',
          { ...values, color },
        )
        await studio.refresh()
        if (!current) location.hash = channelUrl(result)
      } else {
        if (!target) throw new Error('Escolha um canal.')
        const result = await api<Video>(
          editor.video ? endpoint(editor.channel, editor.video) : endpoint(target) + '/videos',
          current ? 'PATCH' : 'POST',
          { ...values, duration: Number(values.duration) },
        )
        await studio.refresh()
        if (!current) location.hash = videoUrl(target, result)
      }
      studio.close()
      studio.notify((isChannel ? 'Canal' : 'Vídeo') + (current ? ' atualizado.' : ' criado.'))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  async function archive() {
    if (!current || !editor.channel) return
    setBusy(true)
    try {
      const path = endpoint(editor.channel, isChannel ? undefined : editor.video)
      await api(path, 'PATCH', { archived: !current.archived })
      await studio.refresh()
      studio.close()
      studio.notify(
        (isChannel ? 'Canal' : 'Vídeo') + (current.archived ? ' restaurado.' : ' arquivado.'),
      )
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title={label} locked={busy}>
      <form onSubmit={save} className="form">
        <h2>{label}</h2>
        {!isChannel &&
          (!editor.video && available.length > 1 ? (
            <label>
              Canal
              <select value={targetId} onChange={(event) => setTarget(event.target.value)}>
                {available.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    {channel.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="row muted">
              <ChannelBadge channel={editor.channel} />
              {editor.channel.name}
            </div>
          ))}
        <label>
          {isChannel ? 'Nome do canal' : 'Título do vídeo'}
          <input
            data-focus
            required
            maxLength={160}
            name={isChannel ? 'name' : 'title'}
            defaultValue={isChannel ? editor.channel?.name : editor.video?.title}
            placeholder={isChannel ? 'Ex. Além do Óbvio' : 'Dê um título ao vídeo'}
            pattern=".*\S.*"
          />
        </label>
        <label>
          Descrição <span className="muted">(opcional)</span>
          <textarea
            rows={3}
            name="description"
            defaultValue={current?.description}
            maxLength={5000}
            placeholder={
              isChannel
                ? 'Tema, público e identidade do canal'
                : 'Ideia principal ou orientações para a produção'
            }
          />
        </label>
        {isChannel ? (
          <>
            <label>
              Idioma
              <input
                name="language"
                required
                maxLength={80}
                defaultValue={editor.channel?.language ?? 'Português'}
              />
            </label>
            <fieldset>
              <legend>Cor do canal</legend>
              <div className="swatches">
                {colors.map((c, i) => (
                  <button
                    className="swatch"
                    key={c}
                    type="button"
                    aria-label={
                      ['Laranja', 'Amarelo', 'Verde', 'Turquesa', 'Azul', 'Violeta', 'Lilás', 'Rosa'][i]
                    }
                    style={{ background: c }}
                    aria-pressed={color === c}
                    onClick={() => setColor(c)}
                  >
                    {color === c && <Check size={16} />}
                  </button>
                ))}
                <input
                  className="custom-color"
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label="Outra cor"
                />
              </div>
            </fieldset>
          </>
        ) : (
          <>
            <div className="fields">
              <label>
                Formato
                <select name="format" defaultValue={editor.video?.format || '9:16'}>
                  <option value="9:16">Vertical, 9:16</option>
                  <option value="16:9">Horizontal, 16:9</option>
                  <option value="1:1">Quadrado, 1:1</option>
                </select>
              </label>
              <label>
                Duração (segundos)
                <input
                  name="duration"
                  type="number"
                  min="1"
                  max="86400"
                  required
                  defaultValue={editor.video?.duration ?? 70}
                />
              </label>
            </div>
            <label>
              Etapa
              <select name="status" defaultValue={editor.video?.status ?? statuses[0]}>
                {statuses.map((s) => (
                  <option key={s} value={s}>
                    {statusLabels[s]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions">
          {current && (
            <button type="button" className="btn quiet" onClick={archive} disabled={busy}>
              {current.archived ? <ArchiveRestore /> : <Archive />}
              {current.archived ? 'Restaurar' : 'Arquivar'}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={studio.close} disabled={busy}>
            Cancelar
          </button>
          <button disabled={busy} className="btn primary">
            {busy
              ? 'Salvando…'
              : current
                ? 'Salvar alterações'
                : isChannel
                  ? 'Criar canal'
                  : 'Criar vídeo'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function ChannelCards({
  items,
  pulses,
}: {
  items: Channel[]
  pulses: Record<string, Pulse | null>
}) {
  const { open } = useStudio()
  return (
    <div className="channel-grid">
      {items.map((c) => {
        const videos = active(c.videos)
        return (
          <article className="channel-card" key={c.id} style={tint(c.color)}>
            <a href={channelUrl(c)}>
              <Covers channel={c} pulses={pulses} />
              <div className="channel-name">
                <ChannelBadge channel={c} />
                <h3>{c.name}</h3>
              </div>
              <div className="facts">
                <span>{videos.length ? count(videos.length, 'vídeo') : 'Nenhum vídeo ainda'}</span>
                <span>{c.language}</span>
                {c.archived && <span>Arquivado</span>}
              </div>
            </a>
            <button
              className="square"
              title="Editar canal"
              aria-label={'Editar ' + c.name}
              onClick={() => open({ kind: 'channel', channel: c })}
            >
              <MoreHorizontal />
            </button>
          </article>
        )
      })}
    </div>
  )
}
function Cover({ video, pulse }: { video: Video; pulse?: Pulse | null }) {
  const { shots } = useShots(video, pulse)
  const shot = shots[Math.floor(shots.length / 2)]
  return shot ? <img src={shot.src} alt="" loading="lazy" /> : <i />
}
function Covers({ channel, pulses }: { channel: Channel; pulses: Record<string, Pulse | null> }) {
  const videos = active(channel.videos).slice(0, 4)
  return (
    <div className="covers">
      {videos.map((v) => (
        <Cover key={v.id} video={v} pulse={pulses[itemId(channel, v)]} />
      ))}
      {!videos.length && <i />}
    </div>
  )
}
function ViewToggle({ archived, set }: { archived: boolean; set: (a: boolean) => void }) {
  return (
    <div className="tabs">
      {['Ativos', 'Arquivados'].map((s, i) => (
        <button key={s} aria-pressed={archived === !!i} onClick={() => set(!!i)}>
          {s}
        </button>
      ))}
    </div>
  )
}
export function Channels() {
  const { open, channels } = useStudio()
  const [q, query] = useState('')
  const [archived, setArchived] = useState(false)
  const list = channels.filter(
    (c) => c.archived === archived && match(q, c.name, c.description, c.language),
  )
  const { pulses } = usePulses(
    list.flatMap((channel) =>
      active(channel.videos)
        .slice(0, 4)
        .map((video) => ({ channel, video })),
    ),
  )
  const add = (
    <button
      className={'btn' + (channels.length ? '' : ' primary')}
      onClick={() => open({ kind: 'channel' })}
    >
      <Plus />
      Novo canal
    </button>
  )
  return (
    <>
      <div className="page-heading">
        <h1>Canais</h1>
        <div className="spacer" />
        {channels.length > 0 && add}
      </div>
      {(channels.length > 6 || channels.some((c) => c.archived)) && (
        <div className="filters">
          <ViewToggle archived={archived} set={setArchived} />
          <span className="spacer" />
          <FieldSearch value={q} set={query} placeholder="Buscar canais" />
        </div>
      )}
      {list.length ? (
        <ChannelCards items={list} pulses={pulses} />
      ) : channels.length ? (
        <Empty
          title={
            q ? 'Nenhum canal encontrado' : archived ? 'Nenhum canal arquivado' : 'Nenhum canal ativo'
          }
          text={
            q
              ? 'Experimente buscar por outro nome.'
              : 'Canais arquivados podem ser restaurados a qualquer momento.'
          }
        />
      ) : (
        <Empty
          title="Crie seu primeiro canal"
          icon={<FolderOpen />}
          text="Cada canal reúne seus vídeos e tem uma pasta própria no Mac."
        >
          {add}
        </Empty>
      )}
    </>
  )
}

export function VideoList({ channel, videos }: { channel: Channel; videos: Video[] }) {
  const { pulses } = usePulses(videos.map((video) => ({ channel, video })))
  return (
    <div className="video-list video-grid">
      {videos.map((v) => (
        <VideoCard key={v.id} channel={channel} video={v} pulse={pulses[itemId(channel, v)]} />
      ))}
    </div>
  )
}
export function ChannelPage({ channel: c }: { channel: Channel }) {
  const { open, channelsPath } = useStudio()
  const [q, query] = useState('')
  const [status, setStatus] = useState('Todas as etapas')
  const [archived, setArchived] = useState(false)
  const list = c.videos.filter(
    (v) =>
      v.archived === archived &&
      (status === 'Todas as etapas' || statusLabels[v.status] === status) &&
      match(q, v.title, v.description),
  )
  const add = !c.archived && (
    <button
      className={'btn' + (c.videos.length ? '' : ' primary')}
      onClick={() => open({ kind: 'video', channel: c })}
    >
      <Plus />
      Novo vídeo
    </button>
  )
  return (
    <>
      <section className="channel-header" style={tint(c.color)}>
        <div className="page-heading">
          <h1>{c.name}</h1>
          <div className="spacer" />
          <button className="btn" onClick={() => open({ kind: 'channel', channel: c })}>
            <PencilLine />
            Editar
          </button>
        </div>
        <div className="facts">
          <span>{count(active(c.videos).length, 'vídeo')}</span>
          <span>{c.language}</span>
          {c.archived && <span>Arquivado</span>}
        </div>
        {c.description && <p className="description">{c.description}</p>}
      </section>
      <ChannelProduction key={c.id} channel={c} />
      <div className="section-title">
        <h2>Vídeos</h2>
        <div className="spacer" />
        {!!c.videos.length && add}
      </div>
      {(c.videos.length > 6 || c.videos.some((v) => v.archived)) && (
        <div className="filters">
          <ViewToggle archived={archived} set={setArchived} />
          <span className="spacer" />
          <FieldSearch value={q} set={query} placeholder="Buscar vídeos" />
          <Select
            label="Etapa"
            value={status}
            set={setStatus}
            items={['Todas as etapas', ...Object.values(statusLabels)]}
          />
        </div>
      )}
      {list.length ? (
        <VideoList channel={c} videos={list} />
      ) : c.videos.length ? (
        <Empty />
      ) : (
        <Empty
          icon={<Clapperboard />}
          title="Nenhum vídeo por aqui"
          text={
            c.archived
              ? 'Restaure este canal para criar novos vídeos.'
              : 'Crie o primeiro vídeo para organizar a produção deste canal.'
          }
        >
          {add}
        </Empty>
      )}
      <section className="info-card">
        <h2>Pasta do canal no Mac</h2>
        <Path path={channelsPath + '/' + c.path} />
      </section>
    </>
  )
}
