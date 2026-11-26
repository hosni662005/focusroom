import { randomUUID } from 'node:crypto'
import {
  buildRoomViewForUser,
  canUpdateTaskStatus,
  requireHost,
  validateChatSend,
} from './permissions.js'
import {
  advanceTimerPhase,
  applyRoomConfigToTimer,
  getRemainingMs,
  normalizeTimerConfig,
  pauseTimer,
  resetTimer,
  startOrResumeTimer,
} from './timer.js'

const VALID_TASK_STATUSES = new Set(['to_do', 'in_progress', 'done'])

/**
 * Registers Socket.IO authentication and real-time room event handlers.
 */
export function registerSocketHandlers(
  io,
  { store, supabaseService, livekitService, disconnectGraceMs = 120_000 },
) {
  function emitToUser(room, userId, event, payload) {
    const sockets = room.socketsByUser.get(userId)
    if (!sockets) return
    for (const sid of sockets) {
      io.to(sid).emit(event, payload)
    }
  }

  function emitToAllParticipants(room, event, payload) {
    for (const userId of room.socketsByUser.keys()) {
      emitToUser(room, userId, event, payload)
    }
  }

  function emitRoomStateToAll(room) {
    const nowMs = Date.now()
    for (const userId of room.socketsByUser.keys()) {
      emitToUser(room, userId, 'room:state', buildRoomViewForUser(room, userId, nowMs))
    }
  }

  function clearTimerTick(room) {
    if (room.tickTimeout) {
      clearTimeout(room.tickTimeout)
      room.tickTimeout = null
    }
  }

  async function applyFocusStartAudioPolicy(room) {
    if (!room.muteMicInFocus) return
    const targets = room.participants.filter((p) => !p.kicked && p.userId !== room.hostId)
    await Promise.all(
      targets.map(async (p) => {
        p.micMuted = true
        await store.repository.upsertParticipant(room.id, p)
        await livekitService.muteParticipantAudio({
          roomCode: room.code,
          userId: p.userId,
          muted: true,
        })
      }),
    )
    emitToAllParticipants(room, 'moderation:muted-all', { reason: 'focus_start' })
  }

  function scheduleTimerTick(room) {
    clearTimerTick(room)
    if (room.timer.phase === 'idle' || room.timer.paused || !room.timer.phaseStartedAt) {
      return
    }
    const delay = getRemainingMs(room.timer, Date.now())
    room.tickTimeout = setTimeout(async () => {
      room.tickTimeout = null
      const remaining = getRemainingMs(room.timer, Date.now())
      if (remaining > 50) {
        scheduleTimerTick(room)
        return
      }
      const previousPhase = room.timer.phase
      const advanced = advanceTimerPhase(room.timer, room, Date.now())
      room.timer = advanced.timer
      if (advanced.focusMsGained > 0) {
        await store.creditFocusMinutes(room, advanced.focusMsGained)
      }
      if (room.timer.phase === 'focus') {
        await applyFocusStartAudioPolicy(room)
      }
      await store.repository.updateRoom(room)
      scheduleTimerTick(room)
      emitRoomStateToAll(room)
      emitToAllParticipants(room, 'timer:phase-changed', {
        previousPhase,
        nextPhase: room.timer.phase,
        cycleCount: room.timer.cycleCount,
      })
    }, delay)
  }

  function getSocketContext(socket) {
    const code = socket.data.roomCode
    const user = socket.data.user
    return { code, user }
  }

  async function detachSocketFromRoom(socket, { explicitLeave = false } = {}) {
    const { code, user } = getSocketContext(socket)
    if (!code || !user) return
    const room = await store.getRoom(code)
    socket.data.roomCode = null
    if (!room) return

    const remainingCount = store.removeSocketForUser(room, user.id, socket.id)
    if (remainingCount > 0) return

    const participant = room.participants.find((p) => p.userId === user.id)
    if (!participant) return

    participant.connected = false
    participant.screenSharing = false
    participant.disconnectedAt = new Date().toISOString()
    await store.repository.upsertParticipant(room.id, participant)

    if (!explicitLeave && !participant.kicked && user.id !== room.hostId && !room.endedAt) {
      store.clearDisconnectTimeout(room, user.id)
      const handle = setTimeout(() => {
        room.disconnectTimeouts.delete(user.id)
        if (!participant.connected && !participant.kicked && !room.endedAt) {
          emitToUser(room, room.hostId, 'participant:disconnect-timeout', {
            userId: participant.userId,
            name: participant.name,
            disconnectedAt: participant.disconnectedAt,
          })
        }
      }, disconnectGraceMs)
      room.disconnectTimeouts.set(user.id, handle)
    }

    emitRoomStateToAll(room)
  }

  // Authenticate Socket.IO handshake using Supabase JWT
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization
      const user = await supabaseService.verifyAccessToken(token)
      if (!user) {
        return next(new Error('Authentification requise.'))
      }
      socket.data.user = user
      return next()
    } catch (err) {
      return next(new Error(err?.message || 'Erreur d’authentification.'))
    }
  })

  io.on('connection', (socket) => {
    socket.emit('time:sync', { serverTime: Date.now() })

    socket.on('time:ping', (_payload, cb) => {
      cb?.({ serverTime: Date.now() })
    })

    socket.on('room:connect', async ({ code }, cb) => {
      try {
        const user = socket.data.user
        const room = await store.getRoom(code)
        if (!room) {
          return cb?.({ ok: false, error: 'Salle introuvable.' })
        }

        const participant = room.participants.find((p) => p.userId === user.id)
        if (!participant) {
          return cb?.({ ok: false, error: 'Veuillez rejoindre la salle avant de vous connecter.' })
        }
        if (participant.kicked) {
          return cb?.({ ok: false, error: 'Vous avez été exclu de cette salle.', kicked: true })
        }

        const isRoomHost = room.hostId === user.id
        if (!isRoomHost && !participant.consentAcceptedAt) {
          return cb?.({
            ok: false,
            error: 'Veuillez accepter l’écran de consentement.',
            requiresConsent: true,
          })
        }

        if (socket.data.roomCode && socket.data.roomCode !== room.code) {
          await detachSocketFromRoom(socket, { explicitLeave: true })
        }

        store.clearDisconnectTimeout(room, user.id)
        store.addSocketForUser(room, user.id, socket.id)
        socket.data.roomCode = room.code

        participant.connected = true
        participant.disconnectedAt = null
        await store.repository.upsertParticipant(room.id, participant)

        // Ensure timer tick is active if server resumed from persistence
        scheduleTimerTick(room)

        const view = buildRoomViewForUser(room, user.id, Date.now())
        cb?.({ ok: true, room: view, serverTime: Date.now() })
        emitRoomStateToAll(room)
      } catch (err) {
        cb?.({ ok: false, error: err?.message || 'Erreur de connexion à la salle.' })
      }
    })

    socket.on('room:sync', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      if (!room) return cb?.({ ok: false, error: 'Salle introuvable.' })
      cb?.({
        ok: true,
        room: buildRoomViewForUser(room, user.id, Date.now()),
        serverTime: Date.now(),
      })
    })

    socket.on('room:leave', async (_payload, cb) => {
      await detachSocketFromRoom(socket, { explicitLeave: true })
      cb?.({ ok: true })
    })

    // --- HOST TIMER CONTROLS (server-enforced) ---

    socket.on('timer:configure', async (payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const normalized = normalizeTimerConfig(payload)
      if (!normalized.ok) return cb?.({ ok: false, error: normalized.error })

      Object.assign(room, normalized.config)
      if (typeof payload?.muteChatInFocus === 'boolean') {
        room.muteChatInFocus = payload.muteChatInFocus
      }
      if (typeof payload?.muteMicInFocus === 'boolean') {
        room.muteMicInFocus = payload.muteMicInFocus
      }
      room.timer = applyRoomConfigToTimer(room.timer, room)
      await store.repository.updateRoom(room)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('timer:start', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const wasIdle = room.timer.phase === 'idle'
      room.timer = startOrResumeTimer(room.timer, room, Date.now())
      if (wasIdle && room.timer.phase === 'focus') {
        await applyFocusStartAudioPolicy(room)
      }
      await store.repository.updateRoom(room)
      scheduleTimerTick(room)
      emitRoomStateToAll(room)
      if (wasIdle) {
        emitToAllParticipants(room, 'timer:phase-changed', {
          previousPhase: 'idle',
          nextPhase: room.timer.phase,
          cycleCount: room.timer.cycleCount,
        })
      }
      cb?.({ ok: true })
    })

    socket.on('timer:pause', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      room.timer = pauseTimer(room.timer, Date.now())
      clearTimerTick(room)
      await store.repository.updateRoom(room)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('timer:skip', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const previousPhase = room.timer.phase
      const advanced = advanceTimerPhase(room.timer, room, Date.now())
      room.timer = advanced.timer
      if (advanced.focusMsGained > 0) {
        await store.creditFocusMinutes(room, advanced.focusMsGained)
      }
      if (room.timer.phase === 'focus') {
        await applyFocusStartAudioPolicy(room)
      }
      await store.repository.updateRoom(room)
      scheduleTimerTick(room)
      emitRoomStateToAll(room)
      emitToAllParticipants(room, 'timer:phase-changed', {
        previousPhase,
        nextPhase: room.timer.phase,
        cycleCount: room.timer.cycleCount,
      })
      cb?.({ ok: true })
    })

    socket.on('timer:reset', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const result = resetTimer(room.timer, room, Date.now())
      room.timer = result.timer
      clearTimerTick(room)
      if (result.focusMsGained > 0) {
        await store.creditFocusMinutes(room, result.focusMsGained)
      }
      await store.repository.updateRoom(room)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('room:end-session', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const reset = resetTimer(room.timer, room, Date.now())
      room.timer = reset.timer
      clearTimerTick(room)
      if (reset.focusMsGained > 0) {
        await store.creditFocusMinutes(room, reset.focusMsGained)
      }
      room.endedAt = new Date().toISOString()
      await store.repository.updateRoom(room)
      await store.syncTasksDoneStats(
        room,
        room.participants.filter((p) => !p.kicked).map((p) => p.userId),
      )

      for (const participant of room.participants.filter((p) => !p.kicked)) {
        emitToUser(
          room,
          participant.userId,
          'session:ended',
          store.buildSessionSummary(room, participant.userId),
        )
      }
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    // --- PRIVATE TASKS ---

    socket.on('tasks:create', async ({ title, description, assignedTo }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const cleanTitle = String(title || '').trim().slice(0, 140)
      if (!cleanTitle) {
        return cb?.({ ok: false, error: 'Le titre de la tâche est requis.' })
      }
      const cleanDescription = String(description || '').trim().slice(0, 1000)

      const validUserIds = new Set(
        room.participants.filter((p) => !p.kicked).map((p) => p.userId),
      )
      const assignees = Array.isArray(assignedTo)
        ? [...new Set(assignedTo.filter((id) => validUserIds.has(id)))]
        : []
      if (assignees.length === 0) {
        return cb?.({
          ok: false,
          error: 'Sélectionnez au moins un participant pour cette tâche.',
        })
      }

      const nowIso = new Date().toISOString()
      const task = {
        id: randomUUID(),
        roomId: room.id,
        title: cleanTitle,
        description: cleanDescription,
        assignedTo: assignees,
        status: 'to_do',
        createdBy: user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      room.tasks.push(task)
      await store.repository.insertTask(task)
      emitRoomStateToAll(room)
      cb?.({ ok: true, task })
    })

    socket.on('tasks:update-status', async ({ taskId, status }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      if (!room) return cb?.({ ok: false, error: 'Salle introuvable.' })
      if (!VALID_TASK_STATUSES.has(status)) {
        return cb?.({ ok: false, error: 'Statut de tâche invalide.' })
      }

      const task = room.tasks.find((t) => t.id === taskId)
      if (!task) return cb?.({ ok: false, error: 'Tâche introuvable.' })
      if (!canUpdateTaskStatus(task, room, user.id)) {
        return cb?.({ ok: false, error: 'Vous ne pouvez modifier que vos propres tâches.' })
      }

      task.status = status
      task.updatedAt = new Date().toISOString()
      await store.repository.updateTask(task)
      await store.syncTasksDoneStats(room, task.assignedTo)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('tasks:delete', async ({ taskId }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const target = room.tasks.find((t) => t.id === taskId)
      if (!target) return cb?.({ ok: false, error: 'Tâche introuvable.' })

      room.tasks = room.tasks.filter((t) => t.id !== taskId)
      await store.repository.deleteTask(taskId)
      await store.syncTasksDoneStats(room, target.assignedTo)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    // --- CHAT (PUBLIC & HOST-ONLY PRIVATE) ---

    socket.on('chat:send', async ({ text, recipientId }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const check = validateChatSend({
        room,
        senderId: user.id,
        recipientId: recipientId || null,
        text,
      })
      if (!check.ok) return cb?.(check)

      const message = {
        id: randomUUID(),
        roomId: room.id,
        senderId: user.id,
        senderName: user.name,
        recipientId: check.recipientId,
        text: check.cleanText,
        createdAt: new Date().toISOString(),
      }
      room.messages.push(message)
      if (room.messages.length > 300) {
        room.messages = room.messages.slice(-300)
      }
      await store.repository.insertMessage(message)

      if (message.recipientId) {
        emitToUser(room, message.senderId, 'chat:message', message)
        if (message.recipientId !== message.senderId) {
          emitToUser(room, message.recipientId, 'chat:message', message)
        }
      } else {
        emitToAllParticipants(room, 'chat:message', message)
      }
      cb?.({ ok: true, message })
    })

    // --- PARTICIPANT STATUS & MEDIA STATE ---

    socket.on('status:update', async ({ manualAway, tabHidden }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      if (!room) return cb?.({ ok: false, error: 'Salle introuvable.' })

      const participant = room.participants.find((p) => p.userId === user.id && !p.kicked)
      if (!participant) return cb?.({ ok: false, error: 'Participant introuvable.' })

      if (typeof manualAway === 'boolean') participant.manualAway = manualAway
      if (typeof tabHidden === 'boolean') participant.tabHidden = tabHidden
      await store.repository.upsertParticipant(room.id, participant)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('media:state', async ({ micMuted, screenSharing, stoppedByUser }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      if (!room) return cb?.({ ok: false, error: 'Salle introuvable.' })

      const participant = room.participants.find((p) => p.userId === user.id && !p.kicked)
      if (!participant) return cb?.({ ok: false, error: 'Participant introuvable.' })

      if (typeof micMuted === 'boolean') {
        if (!micMuted && participant.micLocked && user.id !== room.hostId) {
          await livekitService.muteParticipantAudio({
            roomCode: room.code,
            userId: participant.userId,
            muted: true,
          })
          return cb?.({
            ok: false,
            error: 'Votre micro est verrouillé en sourdine par l’hôte.',
          })
        }
        participant.micMuted = micMuted
      }

      if (typeof screenSharing === 'boolean') {
        const stopped = !screenSharing && Boolean(stoppedByUser || participant.screenSharing)
        participant.screenSharing = screenSharing
        participant.screenStoppedByUser = screenSharing ? false : stopped
        if (stopped) {
          emitToUser(room, room.hostId, 'screen:stopped', {
            userId: participant.userId,
            name: participant.name,
          })
        }
      }

      await store.repository.upsertParticipant(room.id, participant)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    // --- HOST MODERATION (MUTE, LOCK, KICK, UNKICK) ---

    socket.on('moderation:mute', async ({ targetUserId, muted, locked }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const target = room.participants.find((p) => p.userId === targetUserId && !p.kicked)
      if (!target) return cb?.({ ok: false, error: 'Participant introuvable.' })

      if (typeof muted === 'boolean') target.micMuted = muted
      if (typeof locked === 'boolean') target.micLocked = locked
      if (target.micLocked) target.micMuted = true

      await store.repository.upsertParticipant(room.id, target)
      await livekitService.muteParticipantAudio({
        roomCode: room.code,
        userId: target.userId,
        muted: target.micMuted,
      })
      emitToUser(room, target.userId, 'moderation:mic-updated', {
        micMuted: target.micMuted,
        micLocked: target.micLocked,
      })
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('moderation:mute-all', async (_payload, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const targets = room.participants.filter((p) => !p.kicked && p.userId !== room.hostId)
      await Promise.all(
        targets.map(async (p) => {
          p.micMuted = true
          await store.repository.upsertParticipant(room.id, p)
          await livekitService.muteParticipantAudio({
            roomCode: room.code,
            userId: p.userId,
            muted: true,
          })
          emitToUser(room, p.userId, 'moderation:mic-updated', {
            micMuted: true,
            micLocked: p.micLocked,
          })
        }),
      )
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('moderation:kick', async ({ targetUserId }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)
      if (targetUserId === room.hostId) {
        return cb?.({ ok: false, error: 'L’hôte ne peut pas s’exclure lui-même.' })
      }

      const target = room.participants.find((p) => p.userId === targetUserId)
      if (!target) return cb?.({ ok: false, error: 'Participant introuvable.' })

      target.kicked = true
      target.connected = false
      target.screenSharing = false
      target.micMuted = true
      store.clearDisconnectTimeout(room, targetUserId)
      await store.repository.upsertParticipant(room.id, target)
      await livekitService.removeParticipant({ roomCode: room.code, userId: targetUserId })

      const targetSocketIds = [...(room.socketsByUser.get(targetUserId) || [])]
      for (const sid of targetSocketIds) {
        io.to(sid).emit('moderation:kicked', {
          roomCode: room.code,
          reason: 'Vous avez été exclu de la salle par l’hôte.',
        })
        const targetSocket = io.sockets.sockets.get(sid)
        if (targetSocket) {
          targetSocket.data.roomCode = null
        }
        store.removeSocketForUser(room, targetUserId, sid)
      }

      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('moderation:unkick', async ({ targetUserId }, cb) => {
      const { code, user } = getSocketContext(socket)
      const room = await store.getRoom(code)
      const guard = requireHost(room, user.id)
      if (!guard.ok) return cb?.(guard)

      const target = room.participants.find((p) => p.userId === targetUserId)
      if (!target) return cb?.({ ok: false, error: 'Utilisateur introuvable.' })

      target.kicked = false
      await store.repository.upsertParticipant(room.id, target)
      emitRoomStateToAll(room)
      cb?.({ ok: true })
    })

    socket.on('disconnect', async () => {
      await detachSocketFromRoom(socket, { explicitLeave: false })
    })
  })
}
