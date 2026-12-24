import { useEffect, useRef, type ReactNode } from 'react'
import { Check, ChevronDown, Copy, Search, SearchX, X } from 'lucide-react'
import { useStudio } from './model'

export function Modal({
  title,
  children,
  wide = false,
  dismiss,
  locked = false,
}: {
  title: string
  children: ReactNode
  wide?: boolean
  dismiss?: () => void
  locked?: boolean
}) {
  const { close } = useStudio()
  const ref = useRef<HTMLDialogElement>(null)
  const exit = () => {
    if (!locked) (dismiss ?? close)()
  }
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) exit()
      }}
      onCancel={(e) => {
        e.preventDefault()
        exit()
      }}
    >
      <div className="modal-body">
        <button type="button" aria-label="Fechar" className="square dismiss" onClick={exit}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}
export function FieldSearch({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (s: string) => void
  placeholder: string
}) {
  return (
    <label className="filter-search">
      <Search size={16} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function Select({
  value,
  set,
  label,
  items,
}: {
  value: string
  set: (v: string) => void
  label: string
  items: string[]
}) {
  return (
    <label className="select">
      <select value={value} aria-label={label} onChange={(e) => set(e.target.value)}>
        {items.map((i) => (
          <option key={i}>{i}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export function Empty({
  title = 'Nenhum resultado',
  text = 'Experimente outros termos ou filtros.',
  icon = <SearchX />,
  children,
}: {
  title?: string
  text?: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}
export function Path({ path }: { path: string }) {
  const { notify } = useStudio()
  const icon = useRef<HTMLSpanElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path)
      icon.current?.classList.add('copied')
      setTimeout(() => icon.current?.classList.remove('copied'), 1500)
    } catch {
      window.prompt('Copie o caminho local', path)
      notify('Caminho disponível para copiar.')
    }
  }
  return (
    <div className="path">
      <span>{path}</span>
      <button
        className="square"
        type="button"
        onClick={copy}
        aria-label="Copiar caminho"
        title="Copiar caminho"
      >
        <span ref={icon}>
          <Copy size={16} />
          <Check size={16} />
        </span>
      </button>
    </div>
  )
}
