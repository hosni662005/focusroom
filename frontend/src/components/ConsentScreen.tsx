import { useState } from 'react'
import { Eye, Monitor, ShieldCheck } from 'lucide-react'
import { acceptConsentApi } from '../lib/api'

interface ConsentScreenProps {
  roomTitle: string
  roomCode: string
  hostName: string
  accessToken: string
  isReconnect?: boolean
  onAccepted: () => void
  onLeave: () => void
}

export function ConsentScreen({
  roomTitle,
  roomCode,
  hostName,
  accessToken,
  isReconnect,
  onAccepted,
  onLeave,
}: ConsentScreenProps) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleAccept() {
    setSubmitting(true)
    setError(null)
    try {
      await acceptConsentApi(accessToken, roomCode)
      onAccepted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la validation.')
      setSubmitting(false)
    }
  }

  return (
    <div className="consent-shell">
      <div className="card consent-card">
        <div className="consent-badge">
          <ShieldCheck size={22} />
          <span>{isReconnect ? 'Reconnexion — Consentement requis' : 'Consentement avant d’entrer'}</span>
        </div>

        <h1>{roomTitle}</h1>
        <p className="muted">
          Salle <code>{roomCode}</code> · Hôte : <strong>{hostName}</strong>
        </p>

        <div className="consent-points">
          <div className="consent-point">
            <Eye size={18} />
            <div>
              <strong>Visualisation d’écran par l’hôte</strong>
              <p>
                L’hôte (<strong>{hostName}</strong>) peut consulter votre écran partagé pendant la
                session en un clic pour vous accompagner et vérifier votre progression.
              </p>
            </div>
          </div>

          <div className="consent-point">
            <Monitor size={18} />
            <div>
              <strong>Indicateur visible et contrôle total</strong>
              <p>
                Un bandeau visible « Partage d’écran actif » reste affiché en permanence. Aucune
                capture cachée n’est possible : vous pouvez arrêter le partage ou quitter la salle à
                tout moment.
              </p>
            </div>
          </div>
        </div>

        <div className="note-banner">
          Après avoir cliqué sur <strong>Accepter et rejoindre</strong>, votre navigateur vous
          demandera de choisir la fenêtre ou l’écran à partager (nous recommandons une seule fenêtre
          pour préserver votre vie privée).
        </div>

        {error && <div className="alert error">{error}</div>}

        <div className="consent-actions">
          <button type="button" className="btn secondary" onClick={onLeave} disabled={submitting}>
            Quitter
          </button>
          <button type="button" className="btn primary" onClick={handleAccept} disabled={submitting}>
            {submitting ? 'Validation…' : 'Accepter et rejoindre'}
          </button>
        </div>
      </div>
    </div>
  )
}
