import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  Clock,
  Coffee,
  Copy,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Users,
  Video,
  VideoOff,
  VolumeX,
  WifiOff,
} from 'lucide-react'
import { useFocusRoom } from '../hooks/useFocusRoom'
import { useLiveKitMedia } from '../hooks/useLiveKitMedia'
import type { AuthUser, RoomState } from '../types/focusroom'
import { ChatPanel } from './ChatPanel'
import { ConsentScreen } from './ConsentScreen'
import { ScreenViewerModal } from './ScreenViewerModal'
import { SessionSummaryModal } from './SessionSummaryModal'
import { TasksPanel } from './TasksPanel'
import { TimerBar } from './TimerBar'
import { VideoGrid } from './VideoGrid'

interface RoomWorkspaceProps {
  user: AuthUser
  accessToken: string
  initialRoom: RoomState
  initialNeedsConsent: boolean
  onLeaveToLobby: () => void
}

function formatElapsed(isoStart: string, tickNow: number): string {
  const diffSec = Math.max(0, Math.floor((tickNow - new Date(isoStart).getTime()) / 1000))
  const hours = Math.floor(diffSec / 3600)
  const mins = Math.floor((diffSec % 3600) / 60)
  const secs = diffSec % 60
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function RoomWorkspace({
  user,
  accessToken,
  initialRoom,
  initialNeedsConsent,
  onLeaveToLobby,
}: RoomWorkspaceProps) {
  const isHost = initialRoom.hostId === user.id
  const [needsConsent, setNeedsConsent] = useState(!isHost && initialNeedsConsent)
  const [hasAcceptedInitialConsent, setHasAcceptedInitialConsent] = useState(
    isHost || !initialNeedsConsent,
  )
  const [isReconnectConsent, setIsReconnectConsent] = useState(false)
  const [viewingScreenUserId, setViewingScreenUserId] = useState<string | null>(null)
  const [sideTab, setSideTab] = useState<'tasks' | 'chat'>('tasks')
  const [selectedDmUserId, setSelectedDmUserId] = useState<string | null>(null)
  const [preselectedAssigneeId, setPreselectedAssigneeId] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [elapsedTick, setElapsedTick] = useState(() => Date.now())

  const handleNeedReconnectConsent = useCallback(() => {
    setIsReconnectConsent(true)
    setNeedsConsent(true)
  }, [])

  const handleKicked = useCallback(
    (reason: string) => {
      window.alert(reason)
      onLeaveToLobby()
    },
    [onLeaveToLobby],
  )

  const focusRoom = useFocusRoom({
    accessToken,
    roomCode: initialRoom.code,
    readyToConnect: hasAcceptedInitialConsent,
    isHost,
    onNeedReconnectConsent: handleNeedReconnectConsent,
    onKicked: handleKicked,
  })

  const activeRoom = focusRoom.room || initialRoom
  const me = activeRoom.participants.find((p) => p.userId === user.id)
  const hostName =
    activeRoom.participants.find((p) => p.userId === activeRoom.hostId)?.name || 'Hôte'

  const media = useLiveKitMedia({
    accessToken,
    roomCode: initialRoom.code,
    hostId: activeRoom.hostId,
    isHost,
    consentAccepted: !needsConsent,
    viewingScreenUserId,
    micOverrideSignal: focusRoom.micOverrideSignal,
    reportMediaState: focusRoom.reportMediaState,
    onMediaNotice: focusRoom.pushToast,
  })

  useEffect(() => {
    const id = window.setInterval(() => setElapsedTick(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  async function handleCopyInviteLink() {
    const shareUrl = `${window.location.origin}/?room=${activeRoom.code}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
    } catch {
      focusRoom.pushToast('info', `Lien de salle : ${shareUrl}`)
    }
  }

  async function handleLeave() {
    await focusRoom.leaveRoom()
    onLeaveToLobby()
  }

  if (needsConsent) {
    return (
      <ConsentScreen
        roomTitle={activeRoom.title}
        roomCode={activeRoom.code}
        hostName={hostName}
        accessToken={accessToken}
        isReconnect={isReconnectConsent}
        onAccepted={() => {
          setHasAcceptedInitialConsent(true)
          setNeedsConsent(false)
          setIsReconnectConsent(false)
        }}
        onLeave={onLeaveToLobby}
      />
    )
  }

  const viewedParticipant = viewingScreenUserId
    ? activeRoom.participants.find((p) => p.userId === viewingScreenUserId) || null
    : null

  return (
    <div className="workspace-shell">
      {media.screenEnabled && (
        <div className="sharing-banner" role="status">
          <Monitor size={16} />
          <span>
            <strong>Partage d’écran actif</strong> — L’hôte peut visualiser votre fenêtre partagée.
          </span>
          <button type="button" className="btn-xs secondary" onClick={media.toggleScreenShare}>
            Arrêter le partage
          </button>
        </div>
      )}

      {focusRoom.reconnecting && (
        <div className="reconnect-banner" role="alert">
          <WifiOff size={16} />
          <span>Connexion perdue — reconnexion automatique et resynchronisation en cours…</span>
        </div>
      )}

      <header className="room-header">
        <div className="room-title-group">
          <h1>{activeRoom.title}</h1>
          <div className="room-meta-chips">
            <span className="meta-chip">
              Code : <code>{activeRoom.code}</code>
            </span>
            <button type="button" className="meta-chip copy-btn" onClick={handleCopyInviteLink}>
              {copiedLink ? <Check size={13} /> : <Copy size={13} />}
              {copiedLink ? 'Lien copié' : 'Copier le lien'}
            </button>
            <span className="meta-chip">
              <Users size={13} /> {activeRoom.participants.length} / {activeRoom.maxParticipants}
            </span>
            <span className="meta-chip">
              <Clock size={13} /> {formatElapsed(activeRoom.sessionStartedAt, elapsedTick)}
            </span>
          </div>
        </div>

        <div className="room-self-controls">
          <button
            type="button"
            className={`btn ${media.cameraEnabled ? 'secondary' : 'warn-soft'}`}
            onClick={media.toggleCamera}
            title="Activer / couper ma caméra"
          >
            {media.cameraEnabled ? <Video size={16} /> : <VideoOff size={16} />}
            <span>Caméra</span>
          </button>

          <button
            type="button"
            className={`btn ${media.micEnabled ? 'secondary' : 'warn-soft'}`}
            onClick={media.toggleMic}
            disabled={Boolean(me?.micLocked && !isHost)}
            title={me?.micLocked ? 'Micro verrouillé par l’hôte' : 'Activer / couper mon micro'}
          >
            {media.micEnabled ? <Mic size={16} /> : <MicOff size={16} />}
            <span>Micro</span>
          </button>

          {!isHost && (
            <button
              type="button"
              className={`btn ${media.screenEnabled ? 'primary' : 'secondary'}`}
              onClick={media.toggleScreenShare}
            >
              {media.screenEnabled ? <Monitor size={16} /> : <MonitorOff size={16} />}
              <span>{media.screenEnabled ? 'Partage actif' : 'Partager mon écran'}</span>
            </button>
          )}

          <button
            type="button"
            className={`btn ${me?.manualAway ? 'warn-soft' : 'secondary'}`}
            onClick={() => focusRoom.setManualAway(!me?.manualAway)}
          >
            <Coffee size={16} />
            <span>{me?.manualAway ? 'Revenir actif' : 'Me mettre absent'}</span>
          </button>

          {isHost && (
            <button
              type="button"
              className="btn secondary"
              onClick={focusRoom.muteAllParticipants}
              title="Couper le microphone de tous les participants"
            >
              <VolumeX size={16} /> Tout couper
            </button>
          )}

          <button type="button" className="btn danger-soft" onClick={handleLeave}>
            <LogOut size={16} /> Quitter
          </button>
        </div>
      </header>

      <TimerBar
        room={activeRoom}
        remainingMs={focusRoom.remainingMs}
        isHost={isHost}
        onStart={focusRoom.startTimer}
        onPause={focusRoom.pauseTimer}
        onSkip={focusRoom.skipTimer}
        onReset={focusRoom.resetTimer}
        onEndSession={focusRoom.endSession}
        onConfigure={focusRoom.configureTimer}
      />

      {focusRoom.error && <div className="alert error">{focusRoom.error}</div>}

      <div className="workspace-main">
        <div className="workspace-left">
          <VideoGrid
            room={activeRoom}
            currentUserId={user.id}
            isHost={isHost}
            cameraTracks={media.cameraTracks}
            audioTracks={media.audioTracks}
            onViewScreen={(uid) => setViewingScreenUserId(uid)}
            onSelectDm={(uid) => {
              setSelectedDmUserId(uid)
              setSideTab('chat')
            }}
            onAssignTaskTo={(uid) => {
              setPreselectedAssigneeId(uid)
              setSideTab('tasks')
            }}
            onMuteParticipant={focusRoom.muteParticipant}
            onKickParticipant={focusRoom.kickParticipant}
            onUnkickParticipant={focusRoom.unkickParticipant}
          />
        </div>

        <aside className="workspace-side card">
          <div className="side-tabs">
            <button
              type="button"
              className={sideTab === 'tasks' ? 'active' : ''}
              onClick={() => setSideTab('tasks')}
            >
              Tâches ({activeRoom.tasks.length})
            </button>
            <button
              type="button"
              className={sideTab === 'chat' ? 'active' : ''}
              onClick={() => setSideTab('chat')}
            >
              <MessageSquare size={14} /> Chat ({activeRoom.messages.length})
            </button>
          </div>

          {sideTab === 'tasks' ? (
            <TasksPanel
              room={activeRoom}
              isHost={isHost}
              preselectedAssigneeId={preselectedAssigneeId}
              onCreateTask={focusRoom.createTask}
              onUpdateStatus={focusRoom.updateTaskStatus}
              onDeleteTask={focusRoom.deleteTask}
            />
          ) : (
            <ChatPanel
              room={activeRoom}
              currentUserId={user.id}
              isHost={isHost}
              selectedDmUserId={selectedDmUserId}
              onSelectDmUserId={setSelectedDmUserId}
              onSendMessage={focusRoom.sendMessage}
            />
          )}
        </aside>
      </div>

      {focusRoom.toasts.length > 0 && (
        <div className="toast-stack">
          {focusRoom.toasts.map((toast) => (
            <div key={toast.id} className={`toast toast-${toast.tone}`}>
              <span>{toast.message}</span>
              <button type="button" onClick={() => focusRoom.dismissToast(toast.id)}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {isHost && (
        <ScreenViewerModal
          participant={viewedParticipant}
          screenTrack={media.viewedScreenTrack}
          onClose={() => setViewingScreenUserId(null)}
          onSendDm={(uid) => {
            setSelectedDmUserId(uid)
            setSideTab('chat')
          }}
        />
      )}

      <SessionSummaryModal
        summary={focusRoom.sessionSummary}
        isHost={isHost}
        onReturnToLobby={onLeaveToLobby}
      />
    </div>
  )
}
