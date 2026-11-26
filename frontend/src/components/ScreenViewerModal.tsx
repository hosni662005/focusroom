import { useEffect, useRef } from 'react'
import type { Track } from 'livekit-client'
import { MessageSquare, MonitorOff, X } from 'lucide-react'
import type { ParticipantView } from '../types/focusroom'

interface ScreenViewerModalProps {
  participant: ParticipantView | null
  screenTrack: Track | null
  onClose: () => void
  onSendDm: (userId: string) => void
}

export function ScreenViewerModal({
  participant,
  screenTrack,
  onClose,
  onSendDm,
}: ScreenViewerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const el = videoRef.current
    if (!el || !screenTrack) return
    screenTrack.attach(el)
    return () => {
      screenTrack.detach(el)
    }
  }, [screenTrack])

  if (!participant) return null

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card screen-modal">
        <div className="modal-header">
          <div>
            <h3>Écran de {participant.name}</h3>
            <p className="muted small">
              {participant.currentTaskTitle
                ? `Tâche actuelle : ${participant.currentTaskTitle}`
                : 'Aucune tâche en cours'}
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                onSendDm(participant.userId)
                onClose()
              }}
            >
              <MessageSquare size={15} /> Message privé
            </button>
            <button type="button" className="btn secondary" onClick={onClose}>
              <X size={16} /> Fermer
            </button>
          </div>
        </div>

        <div className="screen-stage">
          {screenTrack ? (
            <video ref={videoRef} autoPlay playsInline className="screen-video" />
          ) : (
            <div className="screen-empty">
              <MonitorOff size={36} />
              {participant.screenStoppedByUser ? (
                <p>
                  <strong>{participant.name} a arrêté le partage d’écran.</strong>
                </p>
              ) : participant.screenSharing ? (
                <p>Connexion au flux d’écran en cours…</p>
              ) : (
                <p>{participant.name} ne partage pas son écran actuellement.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
