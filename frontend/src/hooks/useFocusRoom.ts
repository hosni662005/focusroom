import { useCallback, useEffect, useRef, useState } from 'react'
import type { Socket } from 'socket.io-client'
import { createFocusSocket, emitSocketAck, measureClockOffset } from '../lib/socket'
import { notifyPhaseChange } from '../lib/sound'
import type {
  ChatMessage,
  RoomState,
  SessionSummary,
  TaskStatus,
  TimerPreset,
} from '../types/focusroom'

export interface RoomToast {
  id: string
  tone: 'info' | 'warn' | 'error' | 'success'
  message: string
}

interface UseFocusRoomOptions {
  accessToken: string | null
  roomCode: string | null
  readyToConnect: boolean
  isHost: boolean
  onNeedReconnectConsent: () => void
  onKicked: (reason: string) => void
}

export function useFocusRoom({
  accessToken,
  roomCode,
  readyToConnect,
  isHost,
  onNeedReconnectConsent,
  onKicked,
}: UseFocusRoomOptions) {
  const socketRef = useRef<Socket | null>(null)
  const hadConnectedOnceRef = useRef(false)
  const onNeedReconnectConsentRef = useRef(onNeedReconnectConsent)
  onNeedReconnectConsentRef.current = onNeedReconnectConsent
  const onKickedRef = useRef(onKicked)
  onKickedRef.current = onKicked

  const [room, setRoom] = useState<RoomState | null>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [remainingMs, setRemainingMs] = useState(0)
  const [connected, setConnected] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionSummary, setSessionSummary] = useState<SessionSummary | null>(null)
  const [toasts, setToasts] = useState<RoomToast[]>([])
  const [micOverrideSignal, setMicOverrideSignal] = useState<{
    muted: boolean
    locked: boolean
    seq: number
  } | null>(null)

  const pushToast = useCallback((tone: RoomToast['tone'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id))
    }, 5000)
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // Request desktop Notification permission politely when entering a room
  useEffect(() => {
    if (readyToConnect && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  }, [readyToConnect])

  // Connect and maintain Socket.IO session
  useEffect(() => {
    if (!accessToken || !roomCode || !readyToConnect) {
      return
    }

    const socket = createFocusSocket(accessToken)
    socketRef.current = socket
    hadConnectedOnceRef.current = false

    const joinRoomSocket = async (isReconnect: boolean) => {
      const offset = await measureClockOffset(socket)
      setClockOffsetMs(offset)

      const res = await emitSocketAck<{
        ok: boolean
        room?: RoomState
        error?: string
        kicked?: boolean
        requiresConsent?: boolean
      }>(socket, 'room:connect', { code: roomCode })

      if (!res.ok) {
        if (res.kicked) {
          onKickedRef.current(res.error || 'Vous avez été exclu de cette salle.')
          return
        }
        setError(res.error || 'Impossible de se connecter à la salle.')
        return
      }

      if (res.room) {
        setRoom(res.room)
      }
      setError(null)
      setConnected(true)
      setReconnecting(false)

      if (isReconnect && !isHost) {
        onNeedReconnectConsentRef.current()
      }
    }

    socket.on('connect', () => {
      const isReconnect = hadConnectedOnceRef.current
      hadConnectedOnceRef.current = true
      joinRoomSocket(isReconnect).catch((err) => {
        setError(err?.message || 'Erreur de synchronisation avec le serveur.')
      })
    })

    socket.on('disconnect', () => {
      setConnected(false)
      setReconnecting(true)
    })

    socket.on('time:sync', async () => {
      const offset = await measureClockOffset(socket)
      setClockOffsetMs(offset)
    })

    socket.on('room:state', (nextRoom: RoomState) => {
      setRoom(nextRoom)
    })

    socket.on('chat:message', (msg: ChatMessage) => {
      setRoom((prev) => {
        if (!prev) return prev
        if (prev.messages.some((m) => m.id === msg.id)) return prev
        return { ...prev, messages: [...prev.messages, msg] }
      })
    })

    socket.on(
      'timer:phase-changed',
      (payload: { nextPhase: RoomState['timer']['phase'] }) => {
        notifyPhaseChange(payload.nextPhase)
      },
    )

    socket.on('screen:stopped', (payload: { name: string }) => {
      pushToast('warn', `${payload.name} a arrêté le partage d’écran.`)
    })

    socket.on('participant:disconnect-timeout', (payload: { name: string }) => {
      pushToast('warn', `${payload.name} est déconnecté depuis plus de 2 minutes.`)
    })

    socket.on(
      'moderation:mic-updated',
      (payload: { micMuted: boolean; micLocked: boolean }) => {
        setMicOverrideSignal((prev) => ({
          muted: payload.micMuted,
          locked: payload.micLocked,
          seq: (prev?.seq || 0) + 1,
        }))
        if (payload.micLocked) {
          pushToast('warn', 'L’hôte a verrouillé votre micro en sourdine.')
        } else if (payload.micMuted) {
          pushToast('info', 'L’hôte a coupé votre microphone.')
        }
      },
    )

    socket.on('moderation:muted-all', () => {
      setMicOverrideSignal((prev) => ({
        muted: true,
        locked: Boolean(prev?.locked),
        seq: (prev?.seq || 0) + 1,
      }))
      pushToast('info', 'Tous les microphones ont été coupés pour la concentration.')
    })

    socket.on('moderation:kicked', (payload: { reason?: string }) => {
      onKickedRef.current(payload?.reason || 'Vous avez été exclu de la salle par l’hôte.')
    })

    socket.on('session:ended', (summary: SessionSummary) => {
      setSessionSummary(summary)
    })

    socket.connect()

    return () => {
      socket.removeAllListeners()
      socket.disconnect()
      socketRef.current = null
      setConnected(false)
      setReconnecting(false)
    }
  }, [accessToken, roomCode, readyToConnect, isHost, pushToast])

  // Compute remaining timer milliseconds locally using server timestamp + clock offset
  useEffect(() => {
    if (!room) return
    const compute = () => {
      const t = room.timer
      if (t.phase === 'idle') {
        setRemainingMs(t.phaseDuration)
        return
      }
      if (t.paused) {
        setRemainingMs(Math.max(0, t.remainingWhenPaused ?? 0))
        return
      }
      if (!t.phaseStartedAt) {
        setRemainingMs(t.phaseDuration)
        return
      }
      const serverNow = Date.now() + clockOffsetMs
      setRemainingMs(Math.max(0, t.phaseDuration - (serverNow - t.phaseStartedAt)))
    }

    compute()
    const interval = window.setInterval(compute, 250)
    return () => window.clearInterval(interval)
  }, [room, clockOffsetMs])

  // Page Visibility API: mark participant "Absent" when switching away from tab
  useEffect(() => {
    if (!connected || !socketRef.current) return
    const handleVisibility = () => {
      socketRef.current?.emit('status:update', { tabHidden: document.hidden })
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [connected])

  const emitAction = useCallback(
    async (event: string, payload?: unknown) => {
      const socket = socketRef.current
      if (!socket || !socket.connected) {
        pushToast('error', 'Connexion au serveur perdue. Reconnexion en cours…')
        return false
      }
      const res = await emitSocketAck<{ ok: boolean; error?: string }>(socket, event, payload)
      if (!res.ok && res.error) {
        pushToast('error', res.error)
        return false
      }
      return true
    },
    [pushToast],
  )

  const startTimer = useCallback(() => emitAction('timer:start'), [emitAction])
  const pauseTimer = useCallback(() => emitAction('timer:pause'), [emitAction])
  const skipTimer = useCallback(() => emitAction('timer:skip'), [emitAction])
  const resetTimer = useCallback(() => emitAction('timer:reset'), [emitAction])
  const configureTimer = useCallback(
    (cfg: {
      preset: TimerPreset
      focusMin: number
      breakMin: number
      longBreakMin: number
      cycles: number
      muteChatInFocus: boolean
      muteMicInFocus: boolean
    }) => emitAction('timer:configure', cfg),
    [emitAction],
  )
  const endSession = useCallback(() => emitAction('room:end-session'), [emitAction])
  const createTask = useCallback(
    (input: { title: string; description: string; assignedTo: string[] }) =>
      emitAction('tasks:create', input),
    [emitAction],
  )
  const updateTaskStatus = useCallback(
    (taskId: string, status: TaskStatus) =>
      emitAction('tasks:update-status', { taskId, status }),
    [emitAction],
  )
  const deleteTask = useCallback(
    (taskId: string) => emitAction('tasks:delete', { taskId }),
    [emitAction],
  )
  const sendMessage = useCallback(
    (text: string, recipientId: string | null) =>
      emitAction('chat:send', { text, recipientId }),
    [emitAction],
  )
  const setManualAway = useCallback(
    (manualAway: boolean) => emitAction('status:update', { manualAway }),
    [emitAction],
  )
  const reportMediaState = useCallback(
    (state: { micMuted?: boolean; screenSharing?: boolean; stoppedByUser?: boolean }) =>
      emitAction('media:state', state),
    [emitAction],
  )
  const muteParticipant = useCallback(
    (targetUserId: string, muted: boolean, locked?: boolean) =>
      emitAction('moderation:mute', { targetUserId, muted, locked }),
    [emitAction],
  )
  const muteAllParticipants = useCallback(() => emitAction('moderation:mute-all'), [emitAction])
  const kickParticipant = useCallback(
    (targetUserId: string) => emitAction('moderation:kick', { targetUserId }),
    [emitAction],
  )
  const unkickParticipant = useCallback(
    (targetUserId: string) => emitAction('moderation:unkick', { targetUserId }),
    [emitAction],
  )
  const leaveRoom = useCallback(() => emitAction('room:leave'), [emitAction])

  return {
    room,
    remainingMs,
    connected,
    reconnecting,
    error,
    toasts,
    dismissToast,
    pushToast,
    sessionSummary,
    setSessionSummary,
    micOverrideSignal,
    startTimer,
    pauseTimer,
    skipTimer,
    resetTimer,
    configureTimer,
    endSession,
    createTask,
    updateTaskStatus,
    deleteTask,
    sendMessage,
    setManualAway,
    reportMediaState,
    muteParticipant,
    muteAllParticipants,
    kickParticipant,
    unkickParticipant,
    leaveRoom,
  }
}
