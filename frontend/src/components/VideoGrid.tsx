import { useEffect, useRef } from 'react'
import type { Track } from 'livekit-client'
import {
  CheckSquare,
  Crown,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Unlock,
  UserCheck,
  UserX,
} from 'lucide-react'
import type { ParticipantStatus, ParticipantView, RoomState, TimerPhase } from '../types/focusroom'

interface VideoGridProps {
  room: RoomState
  currentUserId: string
  isHost: boolean
  cameraTracks: Map<string, Track>
  audioTracks: Map<string, Track>
  onViewScreen: (userId: string) => void
  onSelectDm: (userId: string) => void
  onAssignTaskTo: (userId: string) => void
  onMuteParticipant: (userId: string, muted: boolean, locked?: boolean) => void
  onKickParticipant: (userId: string) => void
  onUnkickParticipant: (userId: string) => void
}

function getStatusLabel(status: ParticipantStatus, phase: TimerPhase): string {
  if (status === 'disconnected') return 'Déconnecté'
  if (status === 'away') return 'Absent'
  if (status === 'on_break') return phase === 'idle' ? 'En attente' : 'En pause'
  return 'Concentré'
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')
}

function ParticipantTile({
  participant,
  isSelf,
  viewerIsHost,
  phase,
  cameraTrack,
  audioTrack,
  onViewScreen,
  onSelectDm,
  onAssignTaskTo,
  onMuteParticipant,
  onKickParticipant,
}: {
  participant: ParticipantView
  isSelf: boolean
  viewerIsHost: boolean
  phase: TimerPhase
  cameraTrack?: Track
  audioTrack?: Track
  onViewScreen: (userId: string) => void
  onSelectDm: (userId: string) => void
  onAssignTaskTo: (userId: string) => void
  onMuteParticipant: (userId: string, muted: boolean, locked?: boolean) => void
  onKickParticipant: (userId: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    const el = videoRef.current
    if (!el || !cameraTrack) return
    cameraTrack.attach(el)
    return () => {
      cameraTrack.detach(el)
    }
  }, [cameraTrack])

  useEffect(() => {
    const el = audioRef.current
    if (!el || !audioTrack || isSelf) return
    audioTrack.attach(el)
    return () => {
      audioTrack.detach(el)
    }
  }, [audioTrack, isSelf])

  const progressPct =
    participant.tasksTotal && participant.tasksTotal > 0 && participant.tasksDone !== null
      ? Math.round((participant.tasksDone / participant.tasksTotal) * 100)
      : 0

  return (
    <article className={`participant-tile status-border-${participant.status}`}>
      <div className="tile-media">
        {cameraTrack ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isSelf}
            className={`tile-video ${isSelf ? 'mirrored' : ''}`}
          />
        ) : (
          <div className="tile-avatar">{initials(participant.name) || '?'}</div>
        )}

        {!isSelf && <audio ref={audioRef} autoPlay />}

        <div className="tile-top-badges">
          <span className={`status-badge status-${participant.status}`}>
            {getStatusLabel(participant.status, phase)}
          </span>
          {participant.role === 'host' && (
            <span className="role-badge">
              <Crown size={12} /> Hôte
            </span>
          )}
        </div>

        <div className="tile-media-indicators">
          {participant.screenSharing && (
            <span className="indicator-pill sharing" title="Partage d’écran actif">
              <Monitor size={12} /> Écran partagé
            </span>
          )}
          {viewerIsHost && !participant.screenSharing && participant.screenStoppedByUser && (
            <span className="indicator-pill stopped">
              <MonitorOff size={12} /> A arrêté le partage
            </span>
          )}
          <span
            className={`indicator-pill ${participant.micMuted ? 'muted' : 'live'}`}
            title={
              participant.micLocked
                ? 'Micro verrouillé en sourdine'
                : participant.micMuted
                  ? 'Micro coupé'
                  : 'Micro actif'
            }
          >
            {participant.micMuted ? <MicOff size={12} /> : <Mic size={12} />}
            {participant.micLocked && <Lock size={11} />}
          </span>
        </div>
      </div>

      <div className="tile-body">
        <div className="tile-name-row">
          <strong>
            {participant.name}
            {isSelf ? ' (Vous)' : ''}
          </strong>
        </div>

        {(viewerIsHost || isSelf) && (
          <div className="tile-task-box">
            <div className="tile-current-task">
              {participant.currentTaskTitle
                ? `Tâche : ${participant.currentTaskTitle}`
                : 'Aucune tâche attribuée'}
            </div>
            {participant.tasksTotal !== null && participant.tasksTotal > 0 && (
              <div className="task-progress">
                <div className="task-progress-bar">
                  <div className="task-progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
                <span className="small muted">
                  {participant.tasksDone}/{participant.tasksTotal}
                </span>
              </div>
            )}
          </div>
        )}

        {viewerIsHost && participant.role !== 'host' && (
          <div className="tile-host-actions">
            <button
              type="button"
              className={`btn-xs ${participant.screenSharing ? 'primary' : 'secondary'}`}
              onClick={() => onViewScreen(participant.userId)}
              title="Voir l’écran du participant"
            >
              <Monitor size={13} /> Voir l’écran
            </button>
            <button
              type="button"
              className="btn-xs secondary"
              onClick={() => onSelectDm(participant.userId)}
              title="Envoyer un message privé"
            >
              <MessageSquare size={13} />
            </button>
            <button
              type="button"
              className="btn-xs secondary"
              onClick={() => onAssignTaskTo(participant.userId)}
              title="Attribuer une tâche"
            >
              <CheckSquare size={13} />
            </button>
            <button
              type="button"
              className="btn-xs secondary"
              onClick={() => onMuteParticipant(participant.userId, !participant.micMuted)}
              title={participant.micMuted ? 'Autoriser le micro' : 'Couper le micro'}
            >
              {participant.micMuted ? <MicOff size={13} /> : <Mic size={13} />}
            </button>
            <button
              type="button"
              className={`btn-xs ${participant.micLocked ? 'warn' : 'secondary'}`}
              onClick={() =>
                onMuteParticipant(participant.userId, true, !participant.micLocked)
              }
              title={
                participant.micLocked
                  ? 'Déverrouiller le micro'
                  : 'Verrouiller le micro en sourdine'
              }
            >
              {participant.micLocked ? <Lock size={13} /> : <Unlock size={13} />}
            </button>
            <button
              type="button"
              className="btn-xs danger"
              onClick={() => {
                if (window.confirm(`Exclure ${participant.name} de la salle ?`)) {
                  onKickParticipant(participant.userId)
                }
              }}
              title="Exclure de la salle"
            >
              <UserX size={13} />
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

export function VideoGrid({
  room,
  currentUserId,
  isHost,
  cameraTracks,
  audioTracks,
  onViewScreen,
  onSelectDm,
  onAssignTaskTo,
  onMuteParticipant,
  onKickParticipant,
  onUnkickParticipant,
}: VideoGridProps) {
  return (
    <div className="grid-section">
      <div className="video-grid">
        {room.participants.map((p) => (
          <ParticipantTile
            key={p.userId}
            participant={p}
            isSelf={p.userId === currentUserId}
            viewerIsHost={isHost}
            phase={room.timer.phase}
            cameraTrack={cameraTracks.get(p.userId)}
            audioTrack={audioTracks.get(p.userId)}
            onViewScreen={onViewScreen}
            onSelectDm={onSelectDm}
            onAssignTaskTo={onAssignTaskTo}
            onMuteParticipant={onMuteParticipant}
            onKickParticipant={onKickParticipant}
          />
        ))}
      </div>

      {isHost && room.kickedParticipants.length > 0 && (
        <div className="kicked-bar card">
          <strong>Participants exclus :</strong>
          <div className="kicked-chips">
            {room.kickedParticipants.map((kp) => (
              <span key={kp.userId} className="kicked-chip">
                {kp.name}
                <button
                  type="button"
                  className="btn-xs secondary"
                  onClick={() => onUnkickParticipant(kp.userId)}
                >
                  <UserCheck size={12} /> Réautoriser
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
