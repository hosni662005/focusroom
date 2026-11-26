import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRoomViewForUser,
  canUpdateTaskStatus,
  computeParticipantStatus,
  filterMessagesForUser,
  filterTasksForUser,
  requireHost,
  validateChatSend,
} from '../src/permissions.js'
import { createDefaultTimerState } from '../src/timer.js'

function makeSampleRoom() {
  const timer = createDefaultTimerState({ focusMin: 25, breakMin: 5, longBreakMin: 15, cycles: 4 })
  timer.phase = 'focus'
  timer.phaseStartedAt = Date.now()
  return {
    id: 'room-1',
    code: 'FOCUS1',
    title: 'Session Maths',
    hostId: 'user-host',
    hasPassword: false,
    preset: 'classic',
    focusMin: 25,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
    maxParticipants: 12,
    muteChatInFocus: true,
    muteMicInFocus: false,
    timer,
    sessionStartedAt: new Date().toISOString(),
    endedAt: null,
    participants: [
      {
        userId: 'user-host',
        name: 'Saif (Hôte)',
        role: 'host',
        manualAway: false,
        tabHidden: false,
        micMuted: false,
        micLocked: false,
        screenSharing: false,
        consentAcceptedAt: new Date().toISOString(),
        kicked: false,
        connected: true,
        disconnectedAt: null,
      },
      {
        userId: 'user-a',
        name: 'Alice',
        role: 'participant',
        manualAway: false,
        tabHidden: false,
        micMuted: false,
        micLocked: false,
        screenSharing: true,
        consentAcceptedAt: new Date().toISOString(),
        kicked: false,
        connected: true,
        disconnectedAt: null,
      },
      {
        userId: 'user-b',
        name: 'Bob',
        role: 'participant',
        manualAway: false,
        tabHidden: true,
        micMuted: false,
        micLocked: false,
        screenSharing: false,
        consentAcceptedAt: new Date().toISOString(),
        kicked: false,
        connected: true,
        disconnectedAt: null,
      },
    ],
    tasks: [
      {
        id: 't-alice',
        title: 'Réviser algèbre',
        description: '',
        assignedTo: ['user-a'],
        status: 'in_progress',
      },
      {
        id: 't-bob',
        title: 'Rédiger rapport',
        description: '',
        assignedTo: ['user-b'],
        status: 'to_do',
      },
    ],
    messages: [
      { id: 'm1', senderId: 'user-host', recipientId: null, text: 'Bienvenue !' },
      { id: 'm2', senderId: 'user-host', recipientId: 'user-a', text: 'Courage Alice' },
      { id: 'm3', senderId: 'user-b', recipientId: 'user-host', text: 'Question privée' },
    ],
  }
}

test('requireHost blocks participants from host-only controls', () => {
  const room = makeSampleRoom()
  assert.equal(requireHost(room, 'user-host').ok, true)
  assert.equal(requireHost(room, 'user-a').ok, false)
})

test('private tasks are filtered strictly on server and never leak to other participants', () => {
  const room = makeSampleRoom()
  assert.equal(filterTasksForUser(room.tasks, room, 'user-host').length, 2)

  const aliceView = buildRoomViewForUser(room, 'user-a')
  assert.equal(aliceView.tasks.length, 1)
  assert.equal(aliceView.tasks[0].id, 't-alice')

  // Participant A cannot see Participant B's private current task on B's tile
  const bobTileFromAlice = aliceView.participants.find((p) => p.userId === 'user-b')
  assert.equal(bobTileFromAlice.currentTaskTitle, null)
  assert.equal(bobTileFromAlice.tasksTotal, null)

  // Host sees everyone's tasks and progress
  const hostView = buildRoomViewForUser(room, 'user-host')
  const bobTileFromHost = hostView.participants.find((p) => p.userId === 'user-b')
  assert.equal(bobTileFromHost.currentTaskTitle, 'Rédiger rapport')
  assert.equal(bobTileFromHost.tasksTotal, 1)

  // Alice cannot update Bob's task status
  assert.equal(canUpdateTaskStatus(room.tasks[1], room, 'user-a'), false)
  assert.equal(canUpdateTaskStatus(room.tasks[0], room, 'user-a'), true)
})

test('chat rules block public chat in focus for participants and disallow participant-to-participant DMs', () => {
  const room = makeSampleRoom()

  // Public chat during focus blocked for participant, allowed for host
  const alicePublic = validateChatSend({
    room,
    senderId: 'user-a',
    recipientId: null,
    text: 'Salut',
  })
  assert.equal(alicePublic.ok, false)

  const hostPublic = validateChatSend({
    room,
    senderId: 'user-host',
    recipientId: null,
    text: 'Bon focus à tous',
  })
  assert.equal(hostPublic.ok, true)

  // Participant A -> Participant B DM rejected
  const aliceToBob = validateChatSend({
    room,
    senderId: 'user-a',
    recipientId: 'user-b',
    text: 'Psst',
  })
  assert.equal(aliceToBob.ok, false)

  // Participant A -> Host DM allowed
  const aliceToHost = validateChatSend({
    room,
    senderId: 'user-a',
    recipientId: 'user-host',
    text: 'J’ai une question',
  })
  assert.equal(aliceToHost.ok, true)

  // Message visibility filter hides host<->alice DMs from Bob
  const bobMsgs = filterMessagesForUser(room.messages, 'user-b')
  assert.deepEqual(
    bobMsgs.map((m) => m.id),
    ['m1', 'm3'],
  )
})

test('computeParticipantStatus reflects focus, break, away, and disconnected', () => {
  assert.equal(
    computeParticipantStatus({ phase: 'focus', manualAway: false, tabHidden: false, connected: true }),
    'focused',
  )
  assert.equal(
    computeParticipantStatus({ phase: 'short_break', manualAway: false, tabHidden: false, connected: true }),
    'on_break',
  )
  assert.equal(
    computeParticipantStatus({ phase: 'focus', manualAway: false, tabHidden: true, connected: true }),
    'away',
  )
  assert.equal(
    computeParticipantStatus({ phase: 'focus', manualAway: false, tabHidden: false, connected: false }),
    'disconnected',
  )
})
