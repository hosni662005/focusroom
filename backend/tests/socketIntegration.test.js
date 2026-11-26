import test from 'node:test'
import assert from 'node:assert/strict'
import { io as ioClient } from 'socket.io-client'
import { createFocusRoomServer } from '../src/server.js'
import { createMemoryRepository } from '../src/store.js'

const USERS = {
  'tok-host': { id: 'host-1', email: 'host@example.com', name: 'Saif' },
  'tok-alice': { id: 'user-alice', email: 'alice@example.com', name: 'Alice' },
  'tok-bob': { id: 'user-bob', email: 'bob@example.com', name: 'Bob' },
}

function createMockSupabase() {
  return {
    configured: true,
    client: null,
    async verifyAccessToken(raw) {
      const token = String(raw || '').replace(/^Bearer\s+/i, '').trim()
      return USERS[token] || null
    },
  }
}

function createMockLiveKit() {
  const mutedCalls = []
  const removedCalls = []
  return {
    configured: true,
    mutedCalls,
    removedCalls,
    async createParticipantToken({ roomCode, user, isHost }) {
      return {
        token: `lk:${roomCode}:${user.id}:${isHost ? 'host' : 'participant'}`,
        url: 'wss://livekit.test.local',
      }
    },
    async muteParticipantAudio(call) {
      mutedCalls.push(call)
    },
    async removeParticipant(call) {
      removedCalls.push(call)
    },
  }
}

async function apiFetch(baseUrl, path, token, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await res.json()
  return { status: res.status, data }
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res))
  })
}

function connectSocket(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, { auth: { token }, transports: ['websocket'] })
    s.on('connect', () => resolve(s))
    s.on('connect_error', reject)
  })
}

test('FocusRoom server enforces permissions, consent, private tasks, chat rules, and moderation', async (t) => {
  const livekit = createMockLiveKit()
  const { httpServer, io } = createFocusRoomServer({
    config: {
      port: 0,
      clientOrigins: ['http://localhost:5173'],
      supabaseConfigured: true,
      livekitConfigured: true,
    },
    supabaseService: createMockSupabase(),
    livekitService: livekit,
    repository: createMemoryRepository(),
    disconnectGraceMs: 80,
  })

  await new Promise((resolve) => httpServer.listen(0, resolve))
  const port = httpServer.address().port
  const baseUrl = `http://127.0.0.1:${port}`

  t.after(async () => {
    io.close()
    await new Promise((resolve) => httpServer.close(resolve))
  })

  // 1. Host creates password-protected room
  const createRes = await apiFetch(baseUrl, '/api/rooms', 'tok-host', {
    title: 'Atelier Révision',
    preset: 'classic',
    password: 'secret',
    muteChatInFocus: true,
  })
  assert.equal(createRes.status, 201)
  const code = createRes.data.room.code
  assert.equal(createRes.data.room.hasPassword, true)
  assert.equal(createRes.data.room.passwordHash, undefined)

  // 2. Wrong password rejected, correct password accepted
  const badJoin = await apiFetch(baseUrl, `/api/rooms/${code}/join`, 'tok-alice', {
    password: 'wrong',
  })
  assert.equal(badJoin.status, 401)

  const aliceJoin = await apiFetch(baseUrl, `/api/rooms/${code}/join`, 'tok-alice', {
    password: 'secret',
  })
  assert.equal(aliceJoin.status, 200)
  assert.equal(aliceJoin.data.requiresConsent, true)

  // 3. LiveKit token blocked until consent accepted
  const tokenBeforeConsent = await apiFetch(
    baseUrl,
    `/api/rooms/${code}/livekit-token`,
    'tok-alice',
    {},
  )
  assert.equal(tokenBeforeConsent.status, 403)

  await apiFetch(baseUrl, `/api/rooms/${code}/consent`, 'tok-alice', {})
  const tokenAfterConsent = await apiFetch(
    baseUrl,
    `/api/rooms/${code}/livekit-token`,
    'tok-alice',
    {},
  )
  assert.equal(tokenAfterConsent.status, 200)
  assert.match(tokenAfterConsent.data.token, /^lk:/)

  // Bob also joins and accepts consent
  await apiFetch(baseUrl, `/api/rooms/${code}/join`, 'tok-bob', { password: 'secret' })
  await apiFetch(baseUrl, `/api/rooms/${code}/consent`, 'tok-bob', {})

  // 4. Connect Host, Alice, Bob over Socket.IO
  const hostSocket = await connectSocket(baseUrl, 'tok-host')
  const aliceSocket = await connectSocket(baseUrl, 'tok-alice')
  const bobSocket = await connectSocket(baseUrl, 'tok-bob')
  t.after(() => {
    hostSocket.disconnect()
    aliceSocket.disconnect()
    bobSocket.disconnect()
  })

  assert.equal((await emitAck(hostSocket, 'room:connect', { code })).ok, true)
  assert.equal((await emitAck(aliceSocket, 'room:connect', { code })).ok, true)
  assert.equal((await emitAck(bobSocket, 'room:connect', { code })).ok, true)

  // 5. Participant cannot control timer or create tasks
  assert.equal((await emitAck(aliceSocket, 'timer:start', {})).ok, false)
  assert.equal(
    (await emitAck(aliceSocket, 'tasks:create', { title: 'Hack', assignedTo: ['user-alice'] })).ok,
    false,
  )

  // 6. Host starts timer and creates private task for Alice only
  assert.equal((await emitAck(hostSocket, 'timer:start', {})).ok, true)
  const taskRes = await emitAck(hostSocket, 'tasks:create', {
    title: 'Exercice 4',
    description: 'Chapitre 2',
    assignedTo: ['user-alice'],
  })
  assert.equal(taskRes.ok, true)

  const bobSync = await emitAck(bobSocket, 'room:sync', {})
  assert.equal(bobSync.room.tasks.length, 0)

  const aliceSync = await emitAck(aliceSocket, 'room:sync', {})
  assert.equal(aliceSync.room.tasks.length, 1)
  assert.equal(aliceSync.room.tasks[0].title, 'Exercice 4')

  // Bob cannot update Alice's task, Alice can mark it done
  assert.equal(
    (await emitAck(bobSocket, 'tasks:update-status', { taskId: taskRes.task.id, status: 'done' }))
      .ok,
    false,
  )
  assert.equal(
    (await emitAck(aliceSocket, 'tasks:update-status', { taskId: taskRes.task.id, status: 'done' }))
      .ok,
    true,
  )

  // 7. Chat enforcement: public chat blocked during focus for Alice, DMs between Alice & Bob blocked
  assert.equal(
    (await emitAck(aliceSocket, 'chat:send', { text: 'Coucou tout le monde' })).ok,
    false,
  )
  assert.equal(
    (await emitAck(aliceSocket, 'chat:send', { text: 'Message secret', recipientId: 'user-bob' }))
      .ok,
    false,
  )

  const bobReceivedMsgs = []
  bobSocket.on('chat:message', (msg) => bobReceivedMsgs.push(msg))
  const dmHostToAlice = await emitAck(hostSocket, 'chat:send', {
    text: 'Bravo Alice !',
    recipientId: 'user-alice',
  })
  assert.equal(dmHostToAlice.ok, true)
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(bobReceivedMsgs.length, 0)

  // 8. Host locks Alice's mic -> Alice cannot unmute
  assert.equal(
    (
      await emitAck(hostSocket, 'moderation:mute', {
        targetUserId: 'user-alice',
        muted: true,
        locked: true,
      })
    ).ok,
    true,
  )
  assert.equal((await emitAck(aliceSocket, 'media:state', { micMuted: false })).ok, false)

  // 9. Host kicks Bob -> Bob disconnected from LiveKit and blocked from rejoining
  const kickedEvent = new Promise((resolve) => bobSocket.once('moderation:kicked', resolve))
  assert.equal((await emitAck(hostSocket, 'moderation:kick', { targetUserId: 'user-bob' })).ok, true)
  await kickedEvent
  assert.equal(livekit.removedCalls.some((c) => c.userId === 'user-bob'), true)

  const bobRejoin = await apiFetch(baseUrl, `/api/rooms/${code}/join`, 'tok-bob', {
    password: 'secret',
  })
  assert.equal(bobRejoin.status, 403)

  // 10. Disconnect timeout notifies host when Alice drops for > disconnectGraceMs
  const timeoutPromise = new Promise((resolve) =>
    hostSocket.once('participant:disconnect-timeout', resolve),
  )
  aliceSocket.disconnect()
  const timedOut = await timeoutPromise
  assert.equal(timedOut.userId, 'user-alice')

  // 11. Host ends session and receives summary
  const summaryPromise = new Promise((resolve) => hostSocket.once('session:ended', resolve))
  assert.equal((await emitAck(hostSocket, 'room:end-session', {})).ok, true)
  const summary = await summaryPromise
  assert.equal(summary.roomCode, code)
  assert.equal(summary.participants.find((p) => p.userId === 'user-alice').tasksDone, 1)
})
