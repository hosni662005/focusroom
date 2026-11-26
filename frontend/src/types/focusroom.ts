export type UserRole = 'host' | 'participant'

export type TimerPhase = 'idle' | 'focus' | 'short_break' | 'long_break'

export type TimerPreset = 'classic' | 'deep_work' | 'custom'

export type ParticipantStatus = 'focused' | 'on_break' | 'away' | 'disconnected'

export type TaskStatus = 'to_do' | 'in_progress' | 'done'

export interface AuthUser {
  id: string
  email: string
  name: string
}

export interface TimerState {
  phase: TimerPhase
  phaseStartedAt: number | null
  phaseDuration: number
  paused: boolean
  remainingWhenPaused: number | null
  cycleCount: number
  completedFocusCycles: number
  totalFocusMs: number
  serverTime: number
}

export interface ParticipantView {
  userId: string
  name: string
  role: UserRole
  status: ParticipantStatus
  manualAway: boolean
  micMuted: boolean
  micLocked: boolean
  screenSharing: boolean
  screenStoppedByUser: boolean
  consentAcceptedAt: string | null
  connected: boolean
  disconnectedAt: string | null
  tasksTotal: number | null
  tasksDone: number | null
  currentTaskTitle: string | null
}

export interface TaskItem {
  id: string
  roomId: string
  title: string
  description: string
  assignedTo: string[]
  status: TaskStatus
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface ChatMessage {
  id: string
  roomId: string
  senderId: string
  senderName: string
  recipientId: string | null
  text: string
  createdAt: string
}

export interface RoomState {
  id: string
  code: string
  title: string
  hostId: string
  hasPassword: boolean
  preset: TimerPreset
  focusMin: number
  breakMin: number
  longBreakMin: number
  cycles: number
  maxParticipants: number
  muteChatInFocus: boolean
  muteMicInFocus: boolean
  sessionStartedAt: string
  endedAt: string | null
  timer: TimerState
  participants: ParticipantView[]
  kickedParticipants: Array<{ userId: string; name: string }>
  tasks: TaskItem[]
  messages: ChatMessage[]
}

export interface RoomPreview {
  code: string
  title: string
  hasPassword: boolean
  hostName: string
  participantCount: number
  maxParticipants: number
  endedAt: string | null
  alreadyJoined: boolean
  consentAccepted: boolean
  kicked: boolean
  isHost: boolean
}

export interface SessionSummary {
  roomCode: string
  roomTitle: string
  endedAt: string
  completedFocusCycles: number
  totalFocusMinutes: number
  me: {
    userId: string
    focusMinutes: number
    tasksDone: number
    tasksAssigned: number
  }
  participants: Array<{
    userId: string
    name: string
    role: UserRole
    focusMinutes: number
    tasksDone: number
    tasksAssigned: number
  }>
}

export interface PastSessionRecord {
  id: string
  room_id: string
  focus_minutes: number
  tasks_done: number
  date: string
  updated_at: string
  room?: {
    code: string
    title: string
    session_started_at: string
    ended_at: string | null
  } | null
}
