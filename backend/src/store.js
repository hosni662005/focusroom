import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { createDefaultTimerState, normalizeTimerConfig } from './timer.js'

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function hashPassword(password) {
  const clean = String(password || '')
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(clean, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password, storedHash) {
  if (!storedHash) return true
  const parts = String(storedHash).split(':')
  if (parts.length !== 2) return false
  const [salt, keyHex] = parts
  const derived = scryptSync(String(password || ''), salt, 64)
  const expected = Buffer.from(keyHex, 'hex')
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
}

function generateRoomCode(existingChecker) {
  let code = ''
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]
  }
  return existingChecker(code) ? generateRoomCode(existingChecker) : code
}

/**
 * Supabase persistence repository for FocusRoom entities.
 */
export function createSupabaseRepository(supabaseClient) {
  function requireClient() {
    if (!supabaseClient) {
      throw new Error(
        'Base de données Supabase non configurée. Veuillez compléter backend/.env.',
      )
    }
    return supabaseClient
  }

  return {
    async createRoom(room) {
      const db = requireClient()
      const { error: roomError } = await db.from('rooms').insert({
        id: room.id,
        code: room.code,
        title: room.title,
        host_id: room.hostId,
        has_password: room.hasPassword,
        preset: room.preset,
        focus_min: room.focusMin,
        break_min: room.breakMin,
        long_break_min: room.longBreakMin,
        cycles: room.cycles,
        max_participants: room.maxParticipants,
        mute_chat_in_focus: room.muteChatInFocus,
        mute_mic_in_focus: room.muteMicInFocus,
        timer_state: room.timer,
        session_started_at: room.sessionStartedAt,
      })
      if (roomError) throw new Error(roomError.message)

      if (room.passwordHash) {
        const { error: secretError } = await db.from('room_secrets').insert({
          room_id: room.id,
          password_hash: room.passwordHash,
        })
        if (secretError) throw new Error(secretError.message)
      }
    },

    async findRoomByCode(code) {
      const db = requireClient()
      const { data: roomRow, error } = await db
        .from('rooms')
        .select('*')
        .eq('code', code)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!roomRow) return null

      const [secretRes, partRes, taskRes, msgRes, sessionRes] = await Promise.all([
        roomRow.has_password
          ? db.from('room_secrets').select('password_hash').eq('room_id', roomRow.id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        db
          .from('participants')
          .select('*, users:user_id(id, name, email)')
          .eq('room_id', roomRow.id),
        db.from('tasks').select('*').eq('room_id', roomRow.id).order('created_at', { ascending: true }),
        db
          .from('messages')
          .select('*, sender:sender_id(id, name)')
          .eq('room_id', roomRow.id)
          .order('created_at', { ascending: true })
          .limit(200),
        db.from('sessions').select('*').eq('room_id', roomRow.id),
      ])

      if (secretRes.error) throw new Error(secretRes.error.message)
      if (partRes.error) throw new Error(partRes.error.message)
      if (taskRes.error) throw new Error(taskRes.error.message)
      if (msgRes.error) throw new Error(msgRes.error.message)
      if (sessionRes.error) throw new Error(sessionRes.error.message)

      const sessionsByUser = new Map()
      for (const s of sessionRes.data || []) {
        sessionsByUser.set(s.user_id, {
          focusMinutes: s.focus_minutes || 0,
          tasksDone: s.tasks_done || 0,
          date: s.date,
        })
      }

      return {
        id: roomRow.id,
        code: roomRow.code,
        title: roomRow.title,
        hostId: roomRow.host_id,
        hasPassword: roomRow.has_password,
        passwordHash: secretRes.data?.password_hash || null,
        preset: roomRow.preset,
        focusMin: roomRow.focus_min,
        breakMin: roomRow.break_min,
        longBreakMin: roomRow.long_break_min,
        cycles: roomRow.cycles,
        maxParticipants: roomRow.max_participants,
        muteChatInFocus: roomRow.mute_chat_in_focus,
        muteMicInFocus: roomRow.mute_mic_in_focus,
        timer: roomRow.timer_state,
        sessionStartedAt: roomRow.session_started_at,
        endedAt: roomRow.ended_at,
        participants: (partRes.data || []).map((p) => ({
          userId: p.user_id,
          name: p.users?.name || 'Participant',
          role: p.role,
          manualAway: Boolean(p.manual_away),
          tabHidden: Boolean(p.tab_hidden),
          micMuted: Boolean(p.mic_muted),
          micLocked: Boolean(p.mic_locked),
          screenSharing: Boolean(p.screen_sharing),
          screenStoppedByUser: false,
          consentAcceptedAt: p.consent_accepted_at,
          kicked: Boolean(p.kicked),
          connected: false,
          disconnectedAt: p.disconnected_at,
          joinedAt: p.joined_at,
        })),
        tasks: (taskRes.data || []).map((t) => ({
          id: t.id,
          roomId: t.room_id,
          title: t.title,
          description: t.description || '',
          assignedTo: t.assigned_to || [],
          status: t.status,
          createdBy: t.created_by,
          createdAt: t.created_at,
          updatedAt: t.updated_at,
        })),
        messages: (msgRes.data || []).map((m) => ({
          id: m.id,
          roomId: m.room_id,
          senderId: m.sender_id,
          senderName: m.sender?.name || 'Participant',
          recipientId: m.recipient_id || null,
          text: m.text,
          createdAt: m.created_at,
        })),
        sessionsByUser,
      }
    },

    async updateRoom(room) {
      const db = requireClient()
      const { error } = await db
        .from('rooms')
        .update({
          preset: room.preset,
          focus_min: room.focusMin,
          break_min: room.breakMin,
          long_break_min: room.longBreakMin,
          cycles: room.cycles,
          mute_chat_in_focus: room.muteChatInFocus,
          mute_mic_in_focus: room.muteMicInFocus,
          timer_state: room.timer,
          ended_at: room.endedAt,
        })
        .eq('id', room.id)
      if (error) throw new Error(error.message)
    },

    async upsertParticipant(roomId, participant) {
      const db = requireClient()
      const { error } = await db.from('participants').upsert(
        {
          room_id: roomId,
          user_id: participant.userId,
          role: participant.role,
          status: participant.connected
            ? participant.manualAway || participant.tabHidden
              ? 'away'
              : 'focused'
            : 'disconnected',
          manual_away: participant.manualAway,
          tab_hidden: participant.tabHidden,
          mic_muted: participant.micMuted,
          mic_locked: participant.micLocked,
          screen_sharing: participant.screenSharing,
          consent_accepted_at: participant.consentAcceptedAt,
          kicked: participant.kicked,
          disconnected_at: participant.disconnectedAt,
          joined_at: participant.joinedAt,
        },
        { onConflict: 'room_id,user_id' },
      )
      if (error) throw new Error(error.message)
    },

    async insertTask(task) {
      const db = requireClient()
      const { error } = await db.from('tasks').insert({
        id: task.id,
        room_id: task.roomId,
        title: task.title,
        description: task.description,
        assigned_to: task.assignedTo,
        status: task.status,
        created_by: task.createdBy,
        created_at: task.createdAt,
        updated_at: task.updatedAt,
      })
      if (error) throw new Error(error.message)
    },

    async updateTask(task) {
      const db = requireClient()
      const { error } = await db
        .from('tasks')
        .update({
          title: task.title,
          description: task.description,
          assigned_to: task.assignedTo,
          status: task.status,
          updated_at: task.updatedAt,
        })
        .eq('id', task.id)
      if (error) throw new Error(error.message)
    },

    async deleteTask(taskId) {
      const db = requireClient()
      const { error } = await db.from('tasks').delete().eq('id', taskId)
      if (error) throw new Error(error.message)
    },

    async insertMessage(msg) {
      const db = requireClient()
      const { error } = await db.from('messages').insert({
        id: msg.id,
        room_id: msg.roomId,
        sender_id: msg.senderId,
        recipient_id: msg.recipientId,
        text: msg.text,
        created_at: msg.createdAt,
      })
      if (error) throw new Error(error.message)
    },

    async upsertSessionStat({ userId, roomId, focusMinutes, tasksDone }) {
      const db = requireClient()
      const { error } = await db.from('sessions').upsert(
        {
          user_id: userId,
          room_id: roomId,
          focus_minutes: focusMinutes,
          tasks_done: tasksDone,
          date: new Date().toISOString().slice(0, 10),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,room_id' },
      )
      if (error) throw new Error(error.message)
    },

    async listUserSessions(userId) {
      const db = requireClient()
      const { data, error } = await db
        .from('sessions')
        .select('*, room:room_id(code, title, session_started_at, ended_at)')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(20)
      if (error) throw new Error(error.message)
      return data || []
    },
  }
}

/**
 * In-memory repository for unit and integration tests without live Supabase.
 */
export function createMemoryRepository() {
  const roomsByCode = new Map()
  const sessions = []

  return {
    async createRoom(room) {
      roomsByCode.set(room.code, room)
    },
    async findRoomByCode(code) {
      return roomsByCode.get(code) || null
    },
    async updateRoom() {},
    async upsertParticipant() {},
    async insertTask() {},
    async updateTask() {},
    async deleteTask() {},
    async insertMessage() {},
    async upsertSessionStat(stat) {
      const existing = sessions.find(
        (s) => s.user_id === stat.userId && s.room_id === stat.roomId,
      )
      const record = {
        id: existing?.id || randomUUID(),
        user_id: stat.userId,
        room_id: stat.roomId,
        focus_minutes: stat.focusMinutes,
        tasks_done: stat.tasksDone,
        date: new Date().toISOString().slice(0, 10),
        updated_at: new Date().toISOString(),
      }
      if (existing) {
        Object.assign(existing, record)
      } else {
        sessions.push(record)
      }
    },
    async listUserSessions(userId) {
      return sessions.filter((s) => s.user_id === userId)
    },
  }
}

/**
 * Coordinates active rooms in memory (timers, sockets, disconnect grace windows)
 * while persisting changes through the configured repository.
 */
export function createRoomStore(repository) {
  /** @type {Map<string, any>} */
  const activeRooms = new Map()

  async function getRoom(rawCode) {
    const code = String(rawCode || '')
      .trim()
      .toUpperCase()
    if (!code) return null

    if (activeRooms.has(code)) {
      return activeRooms.get(code)
    }

    const loaded = await repository.findRoomByCode(code)
    if (!loaded) return null

    loaded.tickTimeout = null
    loaded.disconnectTimeouts = new Map()
    loaded.socketsByUser = new Map()
    if (!loaded.sessionsByUser) {
      loaded.sessionsByUser = new Map()
    }
    activeRooms.set(code, loaded)
    return loaded
  }

  async function createRoom({ hostUser, title, preset, focusMin, breakMin, longBreakMin, cycles, password, muteChatInFocus, muteMicInFocus, maxParticipants }) {
    const normalized = normalizeTimerConfig({
      preset: preset || 'classic',
      focusMin,
      breakMin,
      longBreakMin,
      cycles,
    })
    if (!normalized.ok) {
      return { ok: false, error: normalized.error }
    }

    const code = generateRoomCode((candidate) => activeRooms.has(candidate))
    const roomId = randomUUID()
    const cleanTitle = String(title || 'Salle FocusRoom').trim().slice(0, 80) || 'Salle FocusRoom'
    const cleanPassword = String(password || '').trim()
    const hasPassword = cleanPassword.length > 0
    const passwordHash = hasPassword ? hashPassword(cleanPassword) : null
    const cappedMax = Math.min(50, Math.max(2, Math.round(Number(maxParticipants) || 12)))
    const nowIso = new Date().toISOString()

    const hostParticipant = {
      userId: hostUser.id,
      name: hostUser.name,
      role: 'host',
      manualAway: false,
      tabHidden: false,
      micMuted: false,
      micLocked: false,
      screenSharing: false,
      screenStoppedByUser: false,
      consentAcceptedAt: nowIso,
      kicked: false,
      connected: false,
      disconnectedAt: null,
      joinedAt: nowIso,
    }

    const room = {
      id: roomId,
      code,
      title: cleanTitle,
      hostId: hostUser.id,
      hasPassword,
      passwordHash,
      ...normalized.config,
      maxParticipants: cappedMax,
      muteChatInFocus: muteChatInFocus !== false,
      muteMicInFocus: Boolean(muteMicInFocus),
      timer: createDefaultTimerState(normalized.config),
      sessionStartedAt: nowIso,
      endedAt: null,
      participants: [hostParticipant],
      tasks: [],
      messages: [],
      sessionsByUser: new Map(),
      tickTimeout: null,
      disconnectTimeouts: new Map(),
      socketsByUser: new Map(),
    }

    await repository.createRoom(room)
    await repository.upsertParticipant(room.id, hostParticipant)
    activeRooms.set(code, room)

    return { ok: true, room }
  }

  async function joinRoom({ code, user, password }) {
    const room = await getRoom(code)
    if (!room) {
      return { ok: false, error: 'Salle introuvable. Vérifiez le code ou le lien.' }
    }
    if (room.endedAt) {
      return { ok: false, error: 'Cette session est déjà terminée.' }
    }

    let participant = room.participants.find((p) => p.userId === user.id)
    if (participant?.kicked) {
      return {
        ok: false,
        error: 'Vous avez été exclu de cette salle par l’hôte.',
        kicked: true,
      }
    }

    if (!participant) {
      if (room.hasPassword && !verifyPassword(password, room.passwordHash)) {
        return {
          ok: false,
          error: 'Mot de passe de la salle requis ou incorrect.',
          requiresPassword: true,
        }
      }

      const activeCount = room.participants.filter((p) => !p.kicked).length
      if (activeCount >= room.maxParticipants) {
        return {
          ok: false,
          error: `La salle a atteint sa capacité maximale (${room.maxParticipants} participants).`,
        }
      }

      participant = {
        userId: user.id,
        name: user.name,
        role: user.id === room.hostId ? 'host' : 'participant',
        manualAway: false,
        tabHidden: false,
        micMuted: false,
        micLocked: false,
        screenSharing: false,
        screenStoppedByUser: false,
        consentAcceptedAt: null,
        kicked: false,
        connected: false,
        disconnectedAt: null,
        joinedAt: new Date().toISOString(),
      }
      room.participants.push(participant)
    } else {
      // Returning user keeps identity & role; password re-check only if never joined
      participant.name = user.name
    }

    await repository.upsertParticipant(room.id, participant)
    return { ok: true, room, participant }
  }

  function addSocketForUser(room, userId, socketId) {
    if (!room.socketsByUser.has(userId)) {
      room.socketsByUser.set(userId, new Set())
    }
    room.socketsByUser.get(userId).add(socketId)
  }

  function removeSocketForUser(room, userId, socketId) {
    const set = room.socketsByUser.get(userId)
    if (!set) return 0
    set.delete(socketId)
    if (set.size === 0) {
      room.socketsByUser.delete(userId)
      return 0
    }
    return set.size
  }

  function clearDisconnectTimeout(room, userId) {
    const handle = room.disconnectTimeouts.get(userId)
    if (handle) {
      clearTimeout(handle)
      room.disconnectTimeouts.delete(userId)
    }
  }

  async function creditFocusMinutes(room, focusMsGained) {
    if (!focusMsGained || focusMsGained <= 0) return
    const deltaMinutes = Math.max(1, Math.round(focusMsGained / 60_000))
    const activeParticipants = room.participants.filter((p) => !p.kicked && p.connected)

    for (const p of activeParticipants) {
      const prev = room.sessionsByUser.get(p.userId) || { focusMinutes: 0, tasksDone: 0 }
      const tasksDone = room.tasks.filter(
        (t) => t.status === 'done' && t.assignedTo.includes(p.userId),
      ).length
      const next = {
        focusMinutes: prev.focusMinutes + deltaMinutes,
        tasksDone,
      }
      room.sessionsByUser.set(p.userId, next)
      await repository.upsertSessionStat({
        userId: p.userId,
        roomId: room.id,
        focusMinutes: next.focusMinutes,
        tasksDone: next.tasksDone,
      })
    }
  }

  async function syncTasksDoneStats(room, affectedUserIds) {
    const uniqueUsers = new Set(affectedUserIds || [])
    for (const userId of uniqueUsers) {
      const prev = room.sessionsByUser.get(userId) || { focusMinutes: 0, tasksDone: 0 }
      const tasksDone = room.tasks.filter(
        (t) => t.status === 'done' && t.assignedTo.includes(userId),
      ).length
      const next = {
        focusMinutes: prev.focusMinutes,
        tasksDone,
      }
      room.sessionsByUser.set(userId, next)
      await repository.upsertSessionStat({
        userId,
        roomId: room.id,
        focusMinutes: next.focusMinutes,
        tasksDone: next.tasksDone,
      })
    }
  }

  function buildSessionSummary(room, viewerUserId) {
    const allSummaries = room.participants
      .filter((p) => !p.kicked)
      .map((p) => {
        const stats = room.sessionsByUser.get(p.userId) || { focusMinutes: 0, tasksDone: 0 }
        const assignedCount = room.tasks.filter((t) => t.assignedTo.includes(p.userId)).length
        const doneCount = room.tasks.filter(
          (t) => t.status === 'done' && t.assignedTo.includes(p.userId),
        ).length
        return {
          userId: p.userId,
          name: p.name,
          role: p.role,
          focusMinutes: stats.focusMinutes,
          tasksDone: doneCount,
          tasksAssigned: assignedCount,
        }
      })

    const isRoomHost = room.hostId === viewerUserId
    return {
      roomCode: room.code,
      roomTitle: room.title,
      endedAt: room.endedAt || new Date().toISOString(),
      completedFocusCycles: room.timer.completedFocusCycles || 0,
      totalFocusMinutes: Math.round((room.timer.totalFocusMs || 0) / 60_000),
      me: allSummaries.find((s) => s.userId === viewerUserId) || {
        userId: viewerUserId,
        focusMinutes: 0,
        tasksDone: 0,
        tasksAssigned: 0,
      },
      participants: isRoomHost ? allSummaries : [],
    }
  }

  return {
    activeRooms,
    repository,
    getRoom,
    createRoom,
    joinRoom,
    addSocketForUser,
    removeSocketForUser,
    clearDisconnectTimeout,
    creditFocusMinutes,
    syncTasksDoneStats,
    buildSessionSummary,
  }
}
