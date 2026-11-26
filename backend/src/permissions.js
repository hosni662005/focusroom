import { buildTimerSnapshot } from './timer.js'

/**
 * Checks whether the given user is the authoritative host of the room.
 */
export function isHost(room, userId) {
  return Boolean(room && userId && room.hostId === userId)
}

/**
 * Server-side guard for host-only operations.
 */
export function requireHost(room, userId) {
  if (!room) {
    return { ok: false, error: 'Salle introuvable.' }
  }
  if (!isHost(room, userId)) {
    return { ok: false, error: 'Action réservée à l’hôte de la salle.' }
  }
  return { ok: true }
}

/**
 * Computes participant status badge from timer phase, visibility/away flags, and connection state.
 * @returns {'focused' | 'on_break' | 'away' | 'disconnected'}
 */
export function computeParticipantStatus({ phase, manualAway, tabHidden, connected }) {
  if (!connected) return 'disconnected'
  if (manualAway || tabHidden) return 'away'
  if (phase === 'short_break' || phase === 'long_break' || phase === 'idle') return 'on_break'
  return 'focused'
}

/**
 * Filters tasks so participants NEVER receive tasks assigned to other participants.
 */
export function filterTasksForUser(tasks, room, userId) {
  if (!Array.isArray(tasks)) return []
  if (isHost(room, userId)) {
    return tasks
  }
  return tasks.filter((task) => Array.isArray(task.assignedTo) && task.assignedTo.includes(userId))
}

/**
 * Checks whether a user can modify the status of a specific task.
 */
export function canUpdateTaskStatus(task, room, userId) {
  if (!task || !room || !userId) return false
  if (isHost(room, userId)) return true
  return Array.isArray(task.assignedTo) && task.assignedTo.includes(userId)
}

/**
 * Validates chat permissions:
 * - Public messages blocked for non-hosts when muteChatInFocus is enabled during focus.
 * - Private messages allowed ONLY between host and a participant (never participant-to-participant).
 */
export function validateChatSend({ room, senderId, recipientId, text }) {
  if (!room) {
    return { ok: false, error: 'Salle introuvable.' }
  }
  const cleanText = String(text || '').trim()
  if (!cleanText || cleanText.length > 2000) {
    return { ok: false, error: 'Le message doit contenir entre 1 et 2000 caractères.' }
  }

  const sender = room.participants.find((p) => p.userId === senderId && !p.kicked)
  if (!sender) {
    return { ok: false, error: 'Vous n’êtes pas actif dans cette salle.' }
  }

  const senderIsHost = isHost(room, senderId)
  if (recipientId) {
    if (recipientId === senderId) {
      return { ok: false, error: 'Impossible de vous envoyer un message privé à vous-même.' }
    }
    const recipient = room.participants.find((p) => p.userId === recipientId && !p.kicked)
    if (!recipient) {
      return { ok: false, error: 'Destinataire introuvable dans la salle.' }
    }
    if (!senderIsHost && recipientId !== room.hostId) {
      return {
        ok: false,
        error: 'Les participants peuvent uniquement envoyer des messages privés à l’hôte.',
      }
    }
    return { ok: true, cleanText, recipientId }
  }

  if (room.muteChatInFocus && room.timer.phase === 'focus' && !senderIsHost) {
    return {
      ok: false,
      error: 'Le chat public est en sourdine pendant la phase de concentration.',
    }
  }

  return { ok: true, cleanText, recipientId: null }
}

/**
 * Filters chat history so private messages are only sent to their sender and recipient.
 */
export function filterMessagesForUser(messages, userId) {
  if (!Array.isArray(messages)) return []
  return messages.filter(
    (msg) => !msg.recipientId || msg.senderId === userId || msg.recipientId === userId,
  )
}

function summarizeTasksForParticipant(tasks, targetUserId) {
  const assigned = tasks.filter(
    (t) => Array.isArray(t.assignedTo) && t.assignedTo.includes(targetUserId),
  )
  const doneCount = assigned.filter((t) => t.status === 'done').length
  const currentTask =
    assigned.find((t) => t.status === 'in_progress') ||
    assigned.find((t) => t.status === 'to_do') ||
    null

  return {
    tasksTotal: assigned.length,
    tasksDone: doneCount,
    currentTaskTitle: currentTask ? currentTask.title : null,
  }
}

/**
 * Builds the per-user room payload so private tasks, private messages, and host-only controls
 * never leak across users at the network boundary.
 */
export function buildRoomViewForUser(room, viewerUserId, nowMs = Date.now()) {
  const viewerIsHost = isHost(room, viewerUserId)
  const activeParticipants = room.participants.filter((p) => !p.kicked)
  const kickedParticipants = viewerIsHost
    ? room.participants
        .filter((p) => p.kicked)
        .map((p) => ({ userId: p.userId, name: p.name }))
    : []

  const participants = activeParticipants.map((p) => {
    const canSeeParticipantTasks = viewerIsHost || p.userId === viewerUserId
    const taskStats = canSeeParticipantTasks
      ? summarizeTasksForParticipant(room.tasks, p.userId)
      : { tasksTotal: null, tasksDone: null, currentTaskTitle: null }

    return {
      userId: p.userId,
      name: p.name,
      role: p.role,
      status: computeParticipantStatus({
        phase: room.timer.phase,
        manualAway: p.manualAway,
        tabHidden: p.tabHidden,
        connected: p.connected,
      }),
      manualAway: p.manualAway,
      micMuted: p.micMuted,
      micLocked: p.micLocked,
      screenSharing: p.screenSharing,
      screenStoppedByUser: Boolean(p.screenStoppedByUser),
      consentAcceptedAt: p.consentAcceptedAt,
      connected: p.connected,
      disconnectedAt: p.disconnectedAt,
      tasksTotal: taskStats.tasksTotal,
      tasksDone: taskStats.tasksDone,
      currentTaskTitle: taskStats.currentTaskTitle,
    }
  })

  return {
    id: room.id,
    code: room.code,
    title: room.title,
    hostId: room.hostId,
    hasPassword: room.hasPassword,
    preset: room.preset,
    focusMin: room.focusMin,
    breakMin: room.breakMin,
    longBreakMin: room.longBreakMin,
    cycles: room.cycles,
    maxParticipants: room.maxParticipants,
    muteChatInFocus: room.muteChatInFocus,
    muteMicInFocus: room.muteMicInFocus,
    sessionStartedAt: room.sessionStartedAt,
    endedAt: room.endedAt,
    timer: buildTimerSnapshot(room.timer, nowMs),
    participants,
    kickedParticipants,
    tasks: filterTasksForUser(room.tasks, room, viewerUserId),
    messages: filterMessagesForUser(room.messages, viewerUserId),
  }
}
