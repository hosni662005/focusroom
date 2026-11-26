import { useEffect, useState, type FormEvent } from 'react'
import { Clock, History, KeyRound, LogOut, Plus, Users } from 'lucide-react'
import { createRoomApi, fetchRoomPreviewApi, fetchSessionsHistoryApi, joinRoomApi } from '../lib/api'
import type { AuthUser, PastSessionRecord, RoomState, TimerPreset } from '../types/focusroom'

interface LobbyScreenProps {
  user: AuthUser
  accessToken: string
  initialRoomCode: string | null
  onSignOut: () => void
  onEnteredRoom: (room: RoomState, requiresConsent: boolean) => void
}

function extractRoomCode(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    if (trimmed.includes('http://') || trimmed.includes('https://')) {
      const url = new URL(trimmed)
      const q = url.searchParams.get('room')
      if (q) return q.trim().toUpperCase()
      const segments = url.pathname.split('/').filter(Boolean)
      return (segments[segments.length - 1] || '').toUpperCase()
    }
  } catch {
    // Fall back to raw code
  }
  return trimmed.toUpperCase()
}

export function LobbyScreen({
  user,
  accessToken,
  initialRoomCode,
  onSignOut,
  onEnteredRoom,
}: LobbyScreenProps) {
  // Host room creation state
  const [title, setTitle] = useState('Session FocusRoom')
  const [preset, setPreset] = useState<TimerPreset>('classic')
  const [focusMin, setFocusMin] = useState(25)
  const [breakMin, setBreakMin] = useState(5)
  const [longBreakMin, setLongBreakMin] = useState(15)
  const [cycles, setCycles] = useState(4)
  const [maxParticipants, setMaxParticipants] = useState(12)
  const [roomPassword, setRoomPassword] = useState('')
  const [muteChatInFocus, setMuteChatInFocus] = useState(true)
  const [muteMicInFocus, setMuteMicInFocus] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Join room state
  const [joinCodeInput, setJoinCodeInput] = useState(initialRoomCode || '')
  const [joinPassword, setJoinPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  // History
  const [sessions, setSessions] = useState<PastSessionRecord[]>([])

  useEffect(() => {
    fetchSessionsHistoryApi(accessToken)
      .then((res) => setSessions(res.sessions || []))
      .catch(() => {})
  }, [accessToken])

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCodeInput(initialRoomCode)
      fetchRoomPreviewApi(accessToken, initialRoomCode)
        .then((preview) => {
          setNeedsPassword(preview.hasPassword && !preview.alreadyJoined)
        })
        .catch(() => {})
    }
  }, [initialRoomCode, accessToken])

  function handlePresetChange(next: TimerPreset) {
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

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault()
    setCreateError(null)
    setCreating(true)
    try {
      const { room } = await createRoomApi(accessToken, {
        title,
        preset,
        focusMin,
        breakMin,
        longBreakMin,
        cycles,
        password: roomPassword,
        muteChatInFocus,
        muteMicInFocus,
        maxParticipants,
      })
      onEnteredRoom(room, false)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erreur lors de la création.')
    } finally {
      setCreating(false)
    }
  }

  async function handleJoinRoom(e: FormEvent) {
    e.preventDefault()
    const code = extractRoomCode(joinCodeInput)
    if (!code) {
      setJoinError('Veuillez saisir un code ou un lien de salle.')
      return
    }
    setJoinError(null)
    setJoining(true)
    try {
      const { room, requiresConsent } = await joinRoomApi(accessToken, code, joinPassword)
      onEnteredRoom(room, requiresConsent)
    } catch (err) {
      const typed = err as Error & { requiresPassword?: boolean }
      if (typed.requiresPassword) {
        setNeedsPassword(true)
      }
      setJoinError(typed.message || 'Impossible de rejoindre cette salle.')
    } finally {
      setJoining(false)
    }
  }

  return (
    <div className="lobby-shell">
      <header className="topbar">
        <div>
          <h1 className="brand-heading">FocusRoom</h1>
          <p className="muted">Connecté en tant que {user.name} ({user.email})</p>
        </div>
        <button type="button" className="btn secondary" onClick={onSignOut}>
          <LogOut size={16} /> Déconnexion
        </button>
      </header>

      <div className="lobby-grid">
        <section className="card">
          <div className="card-header">
            <Plus size={20} className="accent-icon" />
            <div>
              <h2>Créer une salle (Hôte)</h2>
              <p className="muted">Configurez le minuteur Pomodoro et les règles de la salle.</p>
            </div>
          </div>

          <form onSubmit={handleCreateRoom} className="stack-form">
            <label className="field">
              <span>Nom de la session</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                required
              />
            </label>

            <div className="field">
              <span>Préréglage du minuteur</span>
              <div className="preset-grid">
                <button
                  type="button"
                  className={`preset-btn ${preset === 'classic' ? 'active' : ''}`}
                  onClick={() => handlePresetChange('classic')}
                >
                  <strong>Classique</strong>
                  <small>25 / 5 / 15 min · 4 cycles</small>
                </button>
                <button
                  type="button"
                  className={`preset-btn ${preset === 'deep_work' ? 'active' : ''}`}
                  onClick={() => handlePresetChange('deep_work')}
                >
                  <strong>Travail en profondeur</strong>
                  <small>50 / 10 / 20 min · 3 cycles</small>
                </button>
                <button
                  type="button"
                  className={`preset-btn ${preset === 'custom' ? 'active' : ''}`}
                  onClick={() => handlePresetChange('custom')}
                >
                  <strong>Personnalisé</strong>
                  <small>Durées libres</small>
                </button>
              </div>
            </div>

            {preset === 'custom' && (
              <div className="four-col">
                <label className="field">
                  <span>Focus (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={focusMin}
                    onChange={(e) => setFocusMin(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  <span>Pause (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={breakMin}
                    onChange={(e) => setBreakMin(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  <span>Pause longue</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={longBreakMin}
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
                    onChange={(e) => setCycles(Number(e.target.value))}
                  />
                </label>
              </div>
            )}

            <div className="two-col">
              <label className="field">
                <span>Mot de passe (facultatif)</span>
                <div className="input-icon">
                  <KeyRound size={15} />
                  <input
                    type="password"
                    value={roomPassword}
                    onChange={(e) => setRoomPassword(e.target.value)}
                    placeholder="Aucun"
                  />
                </div>
              </label>

              <label className="field">
                <span>Capacité max</span>
                <div className="input-icon">
                  <Users size={15} />
                  <input
                    type="number"
                    min={2}
                    max={50}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  />
                </div>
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
              <span>Couper les micros automatiquement au début de la concentration</span>
            </label>

            {createError && <div className="alert error">{createError}</div>}

            <button type="submit" className="btn primary full" disabled={creating}>
              {creating ? 'Création…' : 'Créer la salle et démarrer'}
            </button>
          </form>
        </section>

        <div className="lobby-side">
          <section className="card">
            <div className="card-header">
              <Clock size={20} className="accent-icon" />
              <div>
                <h2>Rejoindre une salle (Participant)</h2>
                <p className="muted">Entrez le code ou collez le lien partagé par votre hôte.</p>
              </div>
            </div>

            <form onSubmit={handleJoinRoom} className="stack-form">
              <label className="field">
                <span>Code ou lien de la salle</span>
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => {
                    setJoinCodeInput(e.target.value)
                    setJoinError(null)
                  }}
                  placeholder="Ex. K7M9PQ ou https://..."
                  required
                />
              </label>

              {needsPassword && (
                <label className="field">
                  <span>Mot de passe de la salle</span>
                  <input
                    type="password"
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    placeholder="Mot de passe requis"
                    required
                  />
                </label>
              )}

              {joinError && <div className="alert error">{joinError}</div>}

              <button type="submit" className="btn primary full" disabled={joining}>
                {joining ? 'Connexion…' : 'Rejoindre la salle'}
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-header">
              <History size={20} className="accent-icon" />
              <div>
                <h2>Historique récent</h2>
                <p className="muted">Vos minutes de concentration et tâches accomplies.</p>
              </div>
            </div>

            {sessions.length === 0 ? (
              <p className="muted">Aucune session enregistrée pour le moment.</p>
            ) : (
              <div className="history-list">
                {sessions.map((s) => (
                  <div key={s.id} className="history-item">
                    <div>
                      <strong>{s.room?.title || `Salle ${s.room?.code || ''}`}</strong>
                      <div className="muted small">{s.date}</div>
                    </div>
                    <div className="history-metrics">
                      <span>{s.focus_minutes} min</span>
                      <span>{s.tasks_done} tâches</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
