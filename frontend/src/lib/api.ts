import type { PastSessionRecord, RoomPreview, RoomState } from '../types/focusroom'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '')

async function requestJson<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  })

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(payload.error || 'Une erreur serveur est survenue.') as Error & {
      status?: number
      requiresPassword?: boolean
      kicked?: boolean
    }
    err.status = res.status
    err.requiresPassword = Boolean(payload.requiresPassword)
    err.kicked = Boolean(payload.kicked)
    throw err
  }
  return payload as T
}

export function createRoomApi(
  token: string,
  body: {
    title: string
    preset: string
    focusMin?: number
    breakMin?: number
    longBreakMin?: number
    cycles?: number
    password?: string
    muteChatInFocus: boolean
    muteMicInFocus: boolean
    maxParticipants: number
  },
) {
  return requestJson<{ room: RoomState }>('/api/rooms', token, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function fetchRoomPreviewApi(token: string, code: string) {
  return requestJson<RoomPreview>(`/api/rooms/${encodeURIComponent(code)}/preview`, token, {
    method: 'GET',
  })
}

export function joinRoomApi(token: string, code: string, password?: string) {
  return requestJson<{ room: RoomState; requiresConsent: boolean }>(
    `/api/rooms/${encodeURIComponent(code)}/join`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ password: password || '' }),
    },
  )
}

export function acceptConsentApi(token: string, code: string) {
  return requestJson<{ ok: boolean; consentAcceptedAt: string }>(
    `/api/rooms/${encodeURIComponent(code)}/consent`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  )
}

export function fetchLiveKitTokenApi(token: string, code: string) {
  return requestJson<{ token: string; url: string }>(
    `/api/rooms/${encodeURIComponent(code)}/livekit-token`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  )
}

export function fetchSessionsHistoryApi(token: string) {
  return requestJson<{ sessions: PastSessionRecord[] }>('/api/sessions', token, {
    method: 'GET',
  })
}
