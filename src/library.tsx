import { useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Instagram,
  Play,
  RefreshCw,
  Star,
} from 'lucide-react'
import { clock, count, match, useStudio, type Reference, type Technique } from './model'
import { Empty, FieldSearch, Modal, Select } from './ui'

function Brand({ platform: p }: { platform: string }) {
  if (p === 'Instagram') return <Instagram aria-label={p} size={16} />
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" role="img" aria-label={p}>
      <path
        d={
          p === 'X'
            ? 'M2 2h6.1l5.3 7.2 6.2-7.2h2.2l-7.4 8.6 8 11.4h-6L10.7 14 4 22H1.6l8-9.3zM5.2 3.7l12.1 16.6h2L7.2 3.7z'
            : 'M14 2h3c.3 3 2 4.6 5 5v3.6c-1.9-.1-3.5-.7-5-1.8V16a7 7 0 1 1-7-7h1v3.8a3.3 3.3 0 1 0 2.3 3.2V2z'
        }
        fillRule="evenodd"
      />
    </svg>
  )
}
function Save({ id }: { id: string }) {
  const { favorites, favorite } = useStudio()
  const saved = favorites.includes(id)
  const label = saved ? 'Remover dos favoritos' : 'Adicionar aos favoritos'
  return (
    <button
      className="save square"
      aria-pressed={saved}
      aria-label={label}
      title={label}
      onClick={() => favorite(id)}
    >
      <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
export function RefCard({ item: r }: { item: Reference }) {
  const { open } = useStudio()
  return (
    <article className="ref-card">
      <button className="ref-main" title={r.title} onClick={() => open({ kind: 'reference', id: r.id })}>
        <div className="poster">
          {r.poster ? <img alt="" src={r.poster} loading="lazy" decoding="async" /> : <Film />}
          <span className="platform" title={r.platform}>
            <Brand platform={r.platform} />
          </span>
          <span className="duration">{clock(r.duration)}</span>
          <span className="play">
            <Play fill="currentColor" size={18} />
          </span>
        </div>
        <h3>{r.title}</h3>
        <div className="ref-meta">
          <span>{r.author ? '@' + r.author.replace(/^@/, '') : r.platform}</span>
          <small>{r.id}</small>
        </div>
      </button>
      <Save id={r.id} />
    </article>
  )
}
function TechShots({ item }: { item: Technique }) {
  const { references } = useStudio()
  const posters = item.examples
    .map((id) => references.find((r) => r.id === id)?.poster)
    .filter((poster) => !!poster)
    .slice(0, 3)
  return (
    <span className="tech-shots">
      {posters.map((poster) => (
        <img key={poster} src={poster!} alt="" loading="lazy" decoding="async" />
      ))}
    </span>
  )
}
export function TechCard({ item: t }: { item: Technique }) {
  const { open } = useStudio()
  return (
    <button className="tech-card" onClick={() => open({ kind: 'technique', id: t.id })}>
      <TechShots item={t} />
      <div>
        <small>{t.family}</small>
        <h3>{t.name}</h3>
        <span>{count(t.examples.length, 'vídeo')}</span>
      </div>
    </button>
  )
}
function ReferencePlayer({ item: r }: { item: Reference }) {
  const [compat, setCompat] = useState(false)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  function fallback() {
    setError(false)
    setCompat(true)
    setLoading(true)
  }
  return (
    <div className="watch">
      <video
        key={String(compat)}
        controls
        playsInline
        preload={compat ? 'metadata' : 'none'}
        poster={r.poster ?? undefined}
        src={compat ? '/api/compat/' + encodeURIComponent(r.id) + '.mp4' : r.video}
        onLoadedMetadata={() => setLoading(false)}
        onError={() => {
          setError(true)
          setLoading(false)
        }}
      />
      <div className="watch-options">
        {error &&
          (compat
            ? 'Não foi possível abrir a prévia. Verifique o FFmpeg e o arquivo local.'
            : 'O navegador não conseguiu reproduzir o original. ')}
        {compat ? (
          loading ? (
            'Preparando prévia no Mac…'
          ) : (
            !error && 'Prévia compatível em MP4'
          )
        ) : (
          <button onClick={fallback}>
            <RefreshCw size={13} />
            Usar versão compatível
          </button>
        )}
      </div>
    </div>
  )
}
export function RefDetail({ item: r }: { item: Reference }) {
  const { techniques, open } = useStudio()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(r.id)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      window.prompt('Copie o identificador desta referência', r.id)
    }
  }
  return (
    <Modal wide title={r.title}>
      <div className="ref-detail">
        <ReferencePlayer item={r} />
        <div className="ref-data">
          <div className="row muted">
            <Brand platform={r.platform} />
            <span>{r.platform}</span>
            <span>{r.author || r.id}</span>
            <Save id={r.id} />
          </div>
          <h2>{r.title}</h2>
          <div className="row meta">
            <button onClick={copy} title="Copiar ID">
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copiado' : r.id}
            </button>
            <span>{clock(r.duration)}</span>
            <span>
              {r.width} × {r.height}
            </span>
            {r.score != null && (
              <span>
                <Star size={13} />
                {r.score.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}
              </span>
            )}
          </div>
          <div className="tags">
            {r.tags.map((t, i) => (
              <span key={i}>{t}</span>
            ))}
          </div>
          <h3>Técnicas identificadas</h3>
          <div className="tech-links">
            {r.techniques.map((id) => {
              const t = techniques.find((v) => v.id === id)
              return (
                t && (
                  <button key={id} onClick={() => open({ kind: 'technique', id })}>
                    <span>{t.name}</span>
                    <ChevronRight size={15} />
                  </button>
                )
              )
            })}
          </div>
          <div className="row links">
            {r.sheet && (
              <a className="btn primary" href={r.sheet} target="_blank" rel="noreferrer">
                <FileText />
                Análise completa
              </a>
            )}
            {r.source && (
              <a className="btn" href={r.source} target="_blank" rel="noreferrer">
                Fonte
                <ExternalLink size={15} />
              </a>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
export function TechDetail({ item: t }: { item: Technique }) {
  const { references, open } = useStudio()
  return (
    <Modal title={t.name}>
      <div className="tech-detail">
        <div className="row">
          <div>
            <small>{t.family}</small>
            <h2>{t.name}</h2>
          </div>
        </div>
        {[
          ['Objetivo', t.objective],
          ['Camadas', t.layers],
          ['Como funciona', t.logic],
          ['Parâmetros', t.parameters],
          ['Como testar', t.test],
        ].map(([label, value]) => (
          <div key={label}>
            <h3>{label}</h3>
            <p>{value}</p>
          </div>
        ))}
        <h3>{count(t.examples.length, 'referência')}</h3>
        <div className="tech-links">
          {t.examples.map((id) => {
            const r = references.find((v) => v.id === id)
            return (
              r && (
                <button key={id} onClick={() => open({ kind: 'reference', id })}>
                  {r.poster && <img src={r.poster} width="33" height="44" alt="" loading="lazy" />}
                  <span>{r.title}</span>
                  <ChevronRight size={16} />
                </button>
              )
            )
          })}
        </div>
        <a className="btn" href={t.sheet} target="_blank" rel="noreferrer">
          Abrir no catálogo
          <ArrowUpRight size={16} />
        </a>
      </div>
    </Modal>
  )
}
export function References({ saved = false }: { saved?: boolean }) {
  const { references, favorites, techniques } = useStudio()
  const [q, query] = useState('')
  const [platform, setPlatform] = useState('Todas')
  const [format, setFormat] = useState('Todos os formatos')
  const [order, setOrder] = useState('Ordem do acervo')
  const base = saved ? references.filter((r) => favorites.includes(r.id)) : references
  const list = base.filter(
    (r) =>
      (platform === 'Todas' || r.platform === platform) &&
      (format === 'Todos os formatos' ||
        (format === 'Verticais de 60 a 90 s'
          ? r.priority
          : format === 'Verticais'
            ? r.height > r.width
            : r.width >= r.height)) &&
      match(
        q,
        r.title,
        r.author,
        r.id,
        r.tags,
        r.language,
        r.platform,
        r.techniques.map((k) => techniques.find((t) => t.id === k)?.name),
      ),
  )
  if (order === 'Melhor nota') list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  if (order === 'Menor duração') list.sort((a, b) => a.duration - b.duration)
  if (order === 'Maior duração') list.sort((a, b) => b.duration - a.duration)
  if (order === 'Título A–Z') list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
  if (saved && !base.length)
    return (
      <Empty
        title="Seus favoritos"
        text="Use o marcador nas capas para reunir suas referências favoritas neste navegador."
        icon={<Bookmark />}
      >
        <a className="btn primary" href="#/referencias">
          Explorar referências
        </a>
      </Empty>
    )
  return (
    <>
      <div className="page-heading">
        <h1>{saved ? 'Favoritos' : 'Referências'}</h1>
        <span className="total">{list.length}</span>
        <div className="spacer" />
        <FieldSearch value={q} set={query} placeholder="Buscar referências" />
      </div>
      <div className="filters">
        <div className="tabs">
          {['Todas', 'Instagram', 'TikTok', 'X'].map((p) => (
            <button key={p} aria-label={p} aria-pressed={p === platform} onClick={() => setPlatform(p)}>
              {p !== 'Todas' && <Brand platform={p} />}
              {p}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <Select
          label="Formato"
          items={['Todos os formatos', 'Verticais de 60 a 90 s', 'Verticais', 'Outros formatos']}
          value={format}
          set={setFormat}
        />
        <Select
          label="Ordenar"
          items={['Ordem do acervo', 'Melhor nota', 'Menor duração', 'Maior duração', 'Título A–Z']}
          value={order}
          set={setOrder}
        />
      </div>
      {list.length ? (
        <div className="ref-grid">
          {list.map((r) => (
            <RefCard key={r.id} item={r} />
          ))}
        </div>
      ) : (
        <Empty>
          <button
            className="btn"
            onClick={() => {
              setFormat('Todos os formatos')
              setPlatform('Todas')
              query('')
            }}
          >
            Limpar filtros
          </button>
        </Empty>
      )}
    </>
  )
}
export function Techniques() {
  const { techniques } = useStudio()
  const [q, query] = useState('')
  const [family, setFamily] = useState('Todas as famílias')
  const list = techniques.filter(
    (t) =>
      (family === 'Todas as famílias' || family === t.family) &&
      match(q, t.name, t.family, t.id, t.objective, t.layers, t.examples),
  )
  return (
    <>
      <div className="page-heading">
        <h1>Técnicas</h1>
        <span className="total">{list.length}</span>
        <div className="spacer" />
        <FieldSearch value={q} set={query} placeholder="Buscar técnicas" />
        <Select
          items={['Todas as famílias', ...Array.from(new Set(techniques.map((t) => t.family))).sort()]}
          label="Família"
          value={family}
          set={setFamily}
        />
      </div>
      {list.length ? (
        <div className="tech-grid">
          {list.map((t) => (
            <TechCard key={t.id} item={t} />
          ))}
        </div>
      ) : (
        <Empty />
      )}
    </>
  )
}
