import { useEffect, useState, useRef, useCallback, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  Bookmark,
  CircleHelp,
  Clapperboard,
  Film,
  Folder,
  Folders,
  Layers3,
  Menu,
  Plus,
  Search,
  Settings2,
  Video,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  Studio,
  useStudio,
  active,
  api,
  channelUrl,
  match,
  useLocal,
  videoUrl,
  type Channel,
  type Library,
  type Overlay,
} from './model'
import { ChannelPage, Channels, ProjectForm } from './projects'
import { RefDetail, References, TechDetail, Techniques } from './library'
import { Empty, Modal, Path } from './ui'
import { VideoCard } from './film'
import { itemId, nextStep, usePulses } from './pulse'
import '@fontsource-variable/inter'
import './style.css'
import { ReviewEditor } from './editor/Editor'

function Home() {
  const { channels, open } = useStudio()
  const live = active(channels)
  const items = live.flatMap((channel) => active(channel.videos).map((video) => ({ channel, video })))
  const { pulses, ready } = usePulses(items)
  const steps = items
    .map((item) => {
      const pulse = pulses[itemId(item.channel, item.video)]
      return { ...item, pulse, step: pulse ? nextStep(item, pulse) : null }
    })
    .sort(
      (a, b) =>
        (a.step?.rank ?? 7) - (b.step?.rank ?? 7) || b.video.updatedAt.localeCompare(a.video.updatedAt),
    )
  const groups = [
    ['Com você', steps.filter((s) => !s.step || s.step.turn === 'you')],
    ['Com o agente', steps.filter((s) => s.step?.turn === 'agent')],
    ['Concluídos', steps.filter((s) => s.step?.turn === 'done')],
  ] as const
  return (
    <>
      <div className="page-heading">
        <h1>Vídeos</h1>
        <div className="spacer" />
        <button
          className={'btn' + (live.length ? '' : ' primary')}
          onClick={() => open({ kind: 'channel' })}
        >
          <Plus />
          Novo canal
        </button>
        {!!live.length && (
          <button
            className="btn primary"
            onClick={() => open({ kind: 'video', channel: live[0] })}
            title={live.length > 1 ? 'Novo vídeo' : 'Novo vídeo em ' + live[0].name}
          >
            <Plus />
            Novo vídeo
          </button>
        )}
      </div>
      {!items.length && (
        <Empty
          icon={<Clapperboard />}
          title={live.length ? 'Crie o primeiro vídeo' : 'Crie o primeiro canal'}
          text="Cada canal guarda os próprios vídeos e a própria identidade. Você pede ao agente, assiste no editor e aponta o que mudar."
        >
          {!live.length && (
            <a className="btn" href="#/editor">
              Ver demonstração do editor
            </a>
          )}
        </Empty>
      )}
      {ready &&
        groups.map(
          ([title, list]) =>
            !!list.length && (
              <section key={title} className="video-group" aria-label={title}>
                <h2>
                  {title}
                  <span>{list.length}</span>
                </h2>
                <div className="video-grid">
                  {list.map(({ channel, video, pulse }) => (
                    <VideoCard key={video.id} owner channel={channel} video={video} pulse={pulse} />
                  ))}
                </div>
              </section>
            ),
        )}
    </>
  )
}

function QuickSearch() {
  const { channels, techniques, references, open, close } = useStudio()
  const [q, setQ] = useState('')
  const [index, select] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const rows: { name: string; label: string; icon: LucideIcon; action: () => void }[] = []
  const go = (url: string) => () => {
    location.hash = url
    close()
  }
  if (!q.trim()) {
    rows.push(
      { name: 'Novo canal', label: 'Criar', icon: Plus, action: () => open({ kind: 'channel' }) },
      { name: 'Vídeos', label: 'Ir para', icon: Video, action: go('#/home') },
      { name: 'Canais', label: 'Ir para', icon: Folders, action: go('#/channels') },
      { name: 'Demonstração do editor', label: 'Ir para', icon: Clapperboard, action: go('#/editor') },
      { name: 'Referências', label: 'Ir para', icon: Film, action: go('#/references') },
      { name: 'Técnicas', label: 'Ir para', icon: Layers3, action: go('#/techniques') },
    )
  } else {
    for (const c of channels) {
      if (match(q, c.name, c.description))
        rows.push({
          name: c.name,
          label: c.archived ? 'Arquivado' : 'Canal',
          icon: Folder,
          action: go(channelUrl(c)),
        })
      for (const v of c.videos)
        if (match(q, c.name, v.title, v.description))
          rows.push({ name: v.title, label: c.name, icon: Video, action: go(videoUrl(c, v)) })
    }
    for (const r of references)
      if (match(q, r.id, r.title, r.author, r.tags, r.platform))
        rows.push({
          name: r.title,
          label: r.id,
          icon: Film,
          action: () => open({ kind: 'reference', id: r.id }),
        })
    for (const t of techniques)
      if (match(q, t.id, t.name, t.family))
        rows.push({
          name: t.name,
          label: 'Técnica',
          icon: Layers3,
          action: () => open({ kind: 'technique', id: t.id }),
        })
  }
  useEffect(() => {
    box.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index, q])
  return (
    <Modal title="Busca do estúdio">
      <div
        className="quick"
        onKeyDown={(e) => {
          if (!rows.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
          e.preventDefault()
          select((index + (e.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length)
        }}
      >
        <label>
          <Search />
          <input
            data-focus
            value={q}
            onKeyDown={(e) => {
              if (e.key === 'Enter') rows[index]?.action()
            }}
            onChange={(e) => {
              setQ(e.target.value)
              select(0)
            }}
            placeholder="Buscar no estúdio…"
            aria-label="Buscar no estúdio"
          />
        </label>
        <div className="search-results" ref={box}>
          {rows.map(({ icon: Icon, name, label, action }, i) => (
            <button key={i} onClick={action} className={index === i ? 'highlight' : ''}>
              <Icon size={17} />
              <span>{name}</span>
              <small>{label}</small>
            </button>
          ))}
          {!rows.length && <p>Nenhum resultado para essa busca.</p>}
        </div>
      </div>
    </Modal>
  )
}
function Settings() {
  const { channelsPath, refresh } = useStudio()
  const [busy, pending] = useState(false)
  const [synced, showSynced] = useState(false)
  return (
    <Modal title="Preferências">
      <div className="form settings">
        <h2>Preferências</h2>
        <div>
          <h3>Armazenamento local</h3>
          <p>
            Cada canal tem uma pasta neste Mac. Os favoritos e as preferências ficam neste navegador.
          </p>
          <Path path={channelsPath} />
        </div>
        <div>
          <h3>Biblioteca de referências</h3>
          <p>
            Os arquivos da pasta references são somente para leitura. Nenhuma referência é anexada
            automaticamente a um canal.
          </p>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async () => {
              pending(true)
              await refresh()
              pending(false)
              showSynced(true)
              setTimeout(() => showSynced(false), 2000)
            }}
          >
            {busy ? 'Atualizando…' : synced ? 'Leitura concluída' : 'Reler arquivos locais'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
const sections: Record<string, string> = {
  editor: 'Editor',
  home: 'Vídeos',
  channels: 'Canais',
  references: 'Referências',
  techniques: 'Técnicas',
  favorites: 'Favoritos',
}
// Keep existing links and saved tabs usable after the URL change.
const legacySections = new Map(
  Object.entries({
    inicio: 'home',
    canais: 'channels',
    referencias: 'references',
    tecnicas: 'techniques',
    favoritos: 'favorites',
  }),
)
const currentRoute = () => {
  const [section, ...rest] = location.hash.slice(2).split('/')
  return [legacySections.get(section) ?? (section || 'home'), ...rest].join('/')
}
function Shell() {
  const { channels, open, warning } = useStudio()
  const [mobile, showMobile] = useState(false)
  const [route, setRoute] = useState(currentRoute)
  const [page, cid, segment, record] = route.split('/')
  const extra = page === 'editor' ? record : undefined
  const vid = page === 'editor' ? segment : record
  const c = channels.find((it) => it.id === cid)
  const v = c?.videos.find((it) => it.id === vid)
  useEffect(() => {
    const change = () => {
      setRoute(currentRoute())
      showMobile(false)
      window.scrollTo(0, 0)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') showMobile(false)
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    document.title = (v?.title || c?.name || sections[page] || 'Início') + ' | Motion Studio'
  }, [page, c, v])
  function nav(key: string, Icon: LucideIcon) {
    return (
      <a href={'#/' + key} aria-current={page === key ? 'page' : undefined}>
        <Icon size={15} />
        <span>{sections[key]}</span>
      </a>
    )
  }
  let content: ReactNode
  if ((page === 'editor' || (page === 'channels' && vid)) && (!cid || (c && v)))
    return (
      <ReviewEditor key={cid + '/' + vid + '/' + (extra ?? '')} channel={c} video={v} open={extra} />
    )
  if (page === 'editor')
    content = (
      <Empty title="Vídeo indisponível" text="Escolha um vídeo na página de canais.">
        <a href="#/channels" className="btn">
          Ver canais
        </a>
      </Empty>
    )
  if (page === 'home') content = <Home />
  if (page === 'channels' && !cid) content = <Channels />
  if (page === 'channels' && c && !vid) content = <ChannelPage channel={c} />
  if (page === 'references' || page === 'favorites')
    content = <References saved={page === 'favorites'} />
  if (page === 'techniques') content = <Techniques />
  return (
    <div className={'workspace' + (mobile ? ' menu-open' : '')}>
      <header className="sidebar">
        <div className="brand-row">
          <a className="brand" href="#/home" aria-label="Motion Studio">
            <img src="/motion.svg" alt="" width="20" height="20" />
            <span>Motion Studio</span>
          </a>
          <button
            className="mobile-only square"
            aria-label={mobile ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobile}
            onClick={() => showMobile(!mobile)}
          >
            {mobile ? <X /> : <Menu />}
          </button>
        </div>
        <div className="side-body">
          <button
            className="search"
            aria-label="Buscar no estúdio"
            onClick={() => open({ kind: 'search' })}
          >
            <Search size={14} />
            <span>Buscar</span>
            <kbd>⌘K</kbd>
          </button>
          <nav aria-label="Navegação" onClick={() => showMobile(false)}>
            {nav('home', Clapperboard)}
            {nav('references', Film)}
            {nav('techniques', Layers3)}
            {nav('favorites', Bookmark)}
            <div className="side-title">
              <a href="#/channels" aria-current={page === 'channels' && !cid ? 'page' : undefined}>
                Canais
              </a>
              <button
                className="square"
                title="Novo canal"
                aria-label="Adicionar canal"
                onClick={() => open({ kind: 'channel' })}
              >
                <Plus size={14} />
              </button>
            </div>
            {active(channels).map((item) => (
              <a
                key={item.id}
                href={channelUrl(item)}
                aria-current={page === 'channels' && cid === item.id ? 'page' : undefined}
              >
                <i className="channel-dot" style={{ background: item.color }} />
                <span>{item.name}</span>
                <small>{active(item.videos).length}</small>
              </a>
            ))}
          </nav>
          <span className="spacer" />
          <button
            className="side-button"
            onClick={() => open({ kind: 'settings' })}
            aria-label="Preferências"
          >
            <Settings2 size={15} />
            Preferências
          </button>
        </div>
      </header>
      <div className="stage">
        <main key={route}>
          {warning && (
            <div className="error">
              <AlertCircle size={17} />
              {warning}
            </div>
          )}
          {content ?? (
            <Empty
              title="Página indisponível"
              icon={<CircleHelp />}
              text="Confira o endereço ou volte à página inicial."
            >
              <a className="btn" href="#/home">
                Voltar ao início
              </a>
            </Empty>
          )}
        </main>
      </div>
    </div>
  )
}
function App() {
  const [library, setLibrary] = useState<Library>({ references: [], techniques: [] })
  const [channels, setChannels] = useState<Channel[]>([])
  const [path, setPath] = useState('')
  const [projectError, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [toast, notify] = useState('')
  const [stack, overlays] = useState<Overlay[]>([])
  const [favorites, saveFavorites] = useLocal<string[]>('favorites', [])
  const open = (o: Overlay) => overlays((s) => [...s, o])
  const close = () => overlays((s) => s.slice(0, -1))
  const refresh = useCallback(async () => {
    try {
      const list = await api<Channel[]>('channels')
      setChannels(list)
      setError('')
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])
  const load = useCallback(async () => {
    const editor = currentRoute().startsWith('editor')
    const [catalog, status] = await Promise.allSettled([
      editor ? Promise.resolve(null) : api<Library>('library'),
      api<{ channelsPath: string }>('status'),
      refresh(),
    ])
    if (catalog.status === 'fulfilled') {
      if (catalog.value) setLibrary(catalog.value)
    } else setLibrary((prev) => ({ ...prev, warning: catalog.reason.message }))
    if (status.status === 'fulfilled') setPath(status.value.channelsPath)
    setReady(true)
  }, [refresh])
  useEffect(() => {
    void load()
    const nav = (event: HashChangeEvent) => {
      overlays([])
      if (currentRoute().startsWith('editor/')) void refresh()
      else if (new URL(event.oldURL).hash.startsWith('#/editor') && !currentRoute().startsWith('editor'))
        void load()
    }
    const shortcut = (e: KeyboardEvent) => {
      if (currentRoute().startsWith('editor')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) open({ kind: 'search' })
      }
    }
    window.addEventListener('keydown', shortcut)
    window.addEventListener('hashchange', nav)
    return () => {
      window.removeEventListener('keydown', shortcut)
      window.removeEventListener('hashchange', nav)
    }
  }, [load])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => notify(''), 3000)
      return () => clearTimeout(t)
    }
  }, [toast])
  if (!ready) return <div className="loader">Carregando o estúdio…</div>
  const o = stack.at(-1)
  const ref = o?.kind === 'reference' ? library.references.find((r) => r.id === o.id) : null
  const tech = o?.kind === 'technique' ? library.techniques.find((t) => t.id === o.id) : null
  const favorite = (id: string) =>
    saveFavorites((list) => (list.includes(id) ? list.filter((i) => i !== id) : [...list, id]))
  return (
    <Studio.Provider
      value={{
        ...library,
        channels,
        channelsPath: path,
        favorites,
        favorite,
        open,
        close,
        refresh: o?.kind === 'settings' ? load : refresh,
        notify,
      }}
    >
      {projectError && (
        <div role="alert" className="error">
          {projectError}
          <button className="btn" onClick={load}>
            Tentar de novo
          </button>
        </div>
      )}
      <Shell />
      {o?.kind === 'settings' && <Settings />}
      {o?.kind === 'search' && <QuickSearch />}
      {o && (o.kind === 'channel' || o.kind === 'video') && <ProjectForm editor={o} />}
      {ref && <RefDetail item={ref} />}
      {tech && <TechDetail item={tech} />}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </Studio.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
