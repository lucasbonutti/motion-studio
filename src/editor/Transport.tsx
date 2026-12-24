import { useState, type ReactNode } from 'react'
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { timestamp, type Clip, type Transport } from './playback'

export function Icon({
  label,
  children,
  on,
  shortcut,
  action,
  disabled = false,
}: {
  label: string
  children: ReactNode
  on?: boolean
  shortcut?: string
  action: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="square"
      aria-pressed={on}
      aria-label={label}
      title={label + (shortcut ? ' (' + shortcut + ')' : '')}
      onClick={action}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

function TimeDisplay({ t }: { t: Transport }) {
  const [editing, edit] = useState(false)
  const clock = timestamp(t.frame, t.fps)
  function submit(s: string) {
    const parts = s.trim().split(':').map(Number)
    if (parts.every((x) => Number.isInteger(x) && x >= 0)) {
      const frames = (parts.length >= 3 ? parts.pop() : 0) ?? 0
      t.jump(parts.reduce((sum, num) => sum * 60 + num, 0) * t.fps + frames)
    }
    edit(false)
  }
  return (
    <div className="transport-time">
      {editing ? (
        <input
          aria-label="Ir para o instante"
          maxLength={14}
          autoFocus
          onFocus={(e) => e.target.select()}
          defaultValue={clock}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit(e.currentTarget.value)
            if (e.key === 'Escape') edit(false)
          }}
          onBlur={() => edit(false)}
        />
      ) : (
        <button
          title="Digitar um instante (minutos:segundos:quadros)"
          aria-label={'Ir para o instante ' + clock}
          onClick={() => {
            t.pause()
            edit(true)
          }}
        >
          {clock}
        </button>
      )}
      <span>{timestamp(t.total, t.fps)}</span>
    </div>
  )
}

// Previous and next cut, counting the edges of the video.
export function cut(t: Transport, items: Clip[], way: 1 | -1) {
  const points = [0, ...items.map((c) => c.first), t.last]
  const next = way > 0 ? points.find((p) => p > t.frame) : points.findLast((p) => p < t.frame)
  if (next !== undefined) t.jump(next)
}

export function TransportBar({
  t,
  items,
  focus,
  toggleFocus,
}: {
  t: Transport
  items: Clip[]
  focus: boolean
  toggleFocus: () => void
}) {
  return (
    <div className="transport">
      <TimeDisplay t={t} />
      <div className="play-controls">
        <Icon label="Corte anterior" shortcut="↑" action={() => cut(t, items, -1)}>
          <ChevronFirst size={17} />
        </Icon>
        <Icon label="Quadro anterior" shortcut="←" action={() => t.step(-1)}>
          <ChevronLeft size={17} />
        </Icon>
        <button
          className="play-pause"
          aria-label={t.playing ? 'Pausar' : 'Reproduzir'}
          disabled={!t.ready}
          onClick={t.toggle}
          title="Reproduzir ou pausar (Espaço)"
        >
          {t.playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <Icon label="Próximo quadro" shortcut="→" action={() => t.step(1)}>
          <ChevronRight size={17} />
        </Icon>
        <Icon label="Próximo corte" shortcut="↓" action={() => cut(t, items, 1)}>
          <ChevronLast size={17} />
        </Icon>
      </div>
      <div className="play-options">
        {(t.voice || !!t.tracks.length) && (
          <Icon
            label={t.muted ? 'Ativar som' : 'Silenciar tudo'}
            shortcut="M"
            action={() => t.mute(!t.muted)}
          >
            {t.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </Icon>
        )}
        <select
          className="plain-select"
          aria-label="Velocidade"
          title="Velocidade"
          value={t.rate}
          onChange={(e) => {
            t.speed(Number(e.target.value))
            e.currentTarget.blur()
          }}
        >
          {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => (
            <option key={n} value={n}>
              {String(n).replace('.', ',')}×
            </option>
          ))}
        </select>
        <Icon label={focus ? 'Restaurar painéis' : 'Só a prévia'} shortcut="F" action={toggleFocus}>
          {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </Icon>
      </div>
    </div>
  )
}
