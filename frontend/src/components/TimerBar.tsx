import { useState, type FormEvent } from 'react'
import { Pause, Play, RotateCcw, Settings, SkipForward, Square } from 'lucide-react'
import { getPhaseLabel } from '../lib/sound'
import type { RoomState, TimerPreset } from '../types/focusroom'

interface TimerBarProps {
  room: RoomState
  remainingMs: number
  isHost: boolean
  onStart: () => void
  onPause: () => void
  onSkip: () => void
  onReset: () => void
  onEndSession: () => void
  onConfigure: (cfg: {
    preset: TimerPreset
    focusMin: number
    breakMin: number
    longBreakMin: number
    cycles: number
    muteChatInFocus: boolean
    muteMicInFocus: boolean
  }) => Promise<boolean>
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function TimerBar({
  room,
  remainingMs,
  isHost,
  onStart,
  onPause,
  onSkip,
  onReset,
  onEndSession,
  onConfigure,
}: TimerBarProps) {
  const { timer } = room
  const [showSettings, setShowSettings] = useState(false)
  const [preset, setPreset] = useState<TimerPreset>(room.preset)
  const [focusMin, setFocusMin] = useState(room.focusMin)
  const [breakMin, setBreakMin] = useState(room.breakMin)
  const [longBreakMin, setLongBreakMin] = useState(room.longBreakMin)
  const [cycles, setCycles] = useState(room.cycles)
  const [muteChatInFocus, setMuteChatInFocus] = useState(room.muteChatInFocus)
  const [muteMicInFocus, setMuteMicInFocus] = useState(room.muteMicInFocus)

  const progressPct =
    timer.phaseDuration > 0
      ? Math.min(100, Math.max(0, ((timer.phaseDuration - remainingMs) / timer.phaseDuration) * 100))
      : 0

  const isRunning = timer.phase !== 'idle' && !timer.paused

  function handlePresetSelect(next: TimerPreset) {
    setPreset(next)
    if (next === 'classic') {
      setFocusMin(25)
      setBreakMin(5)
      setLongBreakMin(15)
      setCycles(4)
    } else if (next === 'deep_work') {
      setFocusMin(50)
      setBreakMin(10)
      setLongBreakMin(20)
      setCycles(3)
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault()
    const ok = await onConfigure({
      preset,
      focusMin,
      breakMin,
      longBreakMin,
      cycles,
      muteChatInFocus,
      muteMicInFocus,
    })
    if (ok) {
      setShowSettings(false)
    }
  }

  return (
    <section className={`timer-bar phase-${timer.phase}`}>
      <div className="timer-main">
        <div className="timer-meta">
          <span className={`phase-pill phase-${timer.phase}`}>{getPhaseLabel(timer.phase)}</span>
          <span className="cycle-text">
            Cycle {timer.cycleCount > 0 ? timer.cycleCount : 1} · Pause longue après {room.cycles}{' '}
            focus
          </span>
          {timer.paused && <span className="paused-pill">En pause</span>}
        </div>

        <div className="timer-clock" aria-live="polite">
          {formatClock(remainingMs)}
        </div>

        <div className="timer-progress-track">
          <div className="timer-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {isHost ? (
        <div className="timer-controls">
          {!isRunning ? (
            <button type="button" className="btn primary" onClick={onStart}>
              <Play size={16} /> {timer.paused ? 'Reprendre' : 'Démarrer'}
            </button>
          ) : (
            <button type="button" className="btn secondary" onClick={onPause}>
              <Pause size={16} /> Pause
            </button>
          )}
          <button type="button" className="btn secondary" onClick={onSkip} title="Passer à la phase suivante">
            <SkipForward size={16} /> Passer
          </button>
          <button type="button" className="btn secondary" onClick={onReset} title="Réinitialiser le cycle">
            <RotateCcw size={16} /> Réinitialiser
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => setShowSettings((v) => !v)}
            title="Configurer le minuteur"
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className="btn danger-soft"
            onClick={onEndSession}
            title="Terminer la session et afficher le résumé"
          >
            <Square size={15} /> Terminer
          </button>
        </div>
      ) : (
        <div className="timer-readonly-note">
          Minuteur synchronisé avec l’hôte
          <small>
            {room.focusMin} min focus / {room.breakMin} min pause / {room.longBreakMin} min pause longue
          </small>
        </div>
      )}

      {isHost && showSettings && (
        <form className="timer-settings-popover card" onSubmit={handleSaveSettings}>
          <div className="popover-header">
            <strong>Paramètres du minuteur</strong>
            <button type="button" className="btn-link" onClick={() => setShowSettings(false)}>
              Fermer
            </button>
          </div>

          <div className="preset-row">
            <button
              type="button"
              className={`chip ${preset === 'classic' ? 'active' : ''}`}
              onClick={() => handlePresetSelect('classic')}
            >
              Classique (25/5/15)
            </button>
            <button
              type="button"
              className={`chip ${preset === 'deep_work' ? 'active' : ''}`}
              onClick={() => handlePresetSelect('deep_work')}
            >
              Profond (50/10/20)
            </button>
            <button
              type="button"
              className={`chip ${preset === 'custom' ? 'active' : ''}`}
              onClick={() => handlePresetSelect('custom')}
            >
              Personnalisé
            </button>
          </div>

          <div className="four-col">
            <label className="field">
              <span>Focus</span>
              <input
                type="number"
                min={1}
                max={180}
                value={focusMin}
                disabled={preset !== 'custom'}
                onChange={(e) => setFocusMin(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>Pause</span>
              <input
                type="number"
                min={1}
                max={60}
                value={breakMin}
                disabled={preset !== 'custom'}
                onChange={(e) => setBreakMin(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>Longue</span>
              <input
                type="number"
                min={1}
                max={90}
                value={longBreakMin}
                disabled={preset !== 'custom'}
                onChange={(e) => setLongBreakMin(Number(e.target.value))}
              />
            </label>
            <label className="field">
              <span>Cycles</span>
              <input
                type="number"
                min={1}
                max={12}
                value={cycles}
                disabled={preset !== 'custom'}
                onChange={(e) => setCycles(Number(e.target.value))}
              />
            </label>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={muteChatInFocus}
              onChange={(e) => setMuteChatInFocus(e.target.checked)}
            />
            <span>Couper le chat public pendant la concentration</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={muteMicInFocus}
              onChange={(e) => setMuteMicInFocus(e.target.checked)}
            />
            <span>Couper les micros au début de chaque concentration</span>
          </label>

          <button type="submit" className="btn primary full">
            Appliquer les paramètres
          </button>
        </form>
      )}
    </section>
  )
}
