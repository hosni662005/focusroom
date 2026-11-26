import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthScreen } from './components/AuthScreen'
import { LobbyScreen } from './components/LobbyScreen'
import { RoomWorkspace } from './components/RoomWorkspace'
import { joinRoomApi } from './lib/api'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import type { AuthUser, RoomState } from './types/focusroom'

function readRoomCodeFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search)
  const q = params.get('room')?.trim().toUpperCase()
  if (q) return q
  const match = window.location.pathname.match(/\/room\/([A-Z0-9]+)/i)
  return match ? match[1].toUpperCase() : null
}

function writeRoomCodeToUrl(code: string | null) {
  const url = new URL(window.location.href)
  if (code) {
    url.searchParams.set('room', code)
  } else {
    url.searchParams.delete('room')
  }
  window.history.replaceState({}, '', url.toString())
}

function toAuthUser(session: Session | null): AuthUser | null {
  const u = session?.user
  if (!u) return null
  const meta = u.user_metadata || {}
  const name =
    meta.name ||
    meta.full_name ||
    meta.preferred_username ||
    (u.email ? u.email.split('@')[0] : 'Participant')
  return {
    id: u.id,
    email: u.email || '',
    name: String(name).trim() || 'Participant',
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured)
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(() => readRoomCodeFromUrl())
  const [activeRoom, setActiveRoom] = useState<{
    room: RoomState
    requiresConsent: boolean
  } | null>(null)
  const [autoJoinError, setAutoJoinError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) return
    let mounted = true

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setAuthReady(true)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (!nextSession) {
        setActiveRoom(null)
      }
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  // Auto-rejoin room from URL (?room=CODE) after page reload when no password is needed
  useEffect(() => {
    if (!session?.access_token || activeRoom || !initialRoomCode) return
    let cancelled = false

    joinRoomApi(session.access_token, initialRoomCode)
      .then(({ room, requiresConsent }) => {
        if (cancelled) return
        setAutoJoinError(null)
        setActiveRoom({ room, requiresConsent })
      })
      .catch((err) => {
        if (cancelled) return
        const typed = err as Error & { requiresPassword?: boolean }
        if (!typed.requiresPassword) {
          setAutoJoinError(typed.message || null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [session?.access_token, activeRoom, initialRoomCode])

  const user = toAuthUser(session)

  async function handleSignOut() {
    if (supabase) {
      await supabase.auth.signOut()
    }
    setActiveRoom(null)
    writeRoomCodeToUrl(null)
    setInitialRoomCode(null)
  }

  if (!authReady) {
    return (
      <div className="loading-screen">
        <div className="card">Chargement de FocusRoom…</div>
      </div>
    )
  }

  if (!user || !session?.access_token) {
    return <AuthScreen />
  }

  if (activeRoom) {
    return (
      <RoomWorkspace
        user={user}
        accessToken={session.access_token}
        initialRoom={activeRoom.room}
        initialNeedsConsent={activeRoom.room.hostId !== user.id}
        onLeaveToLobby={() => {
          setActiveRoom(null)
          setInitialRoomCode(null)
          writeRoomCodeToUrl(null)
        }}
      />
    )
  }

  return (
    <>
      {autoJoinError && (
        <div className="top-banner-error">
          {autoJoinError}
          <button type="button" onClick={() => setAutoJoinError(null)}>
            ×
          </button>
        </div>
      )}
      <LobbyScreen
        user={user}
        accessToken={session.access_token}
        initialRoomCode={initialRoomCode}
        onSignOut={handleSignOut}
        onEnteredRoom={(room, requiresConsent) => {
          writeRoomCodeToUrl(room.code)
          setInitialRoomCode(room.code)
          setActiveRoom({ room, requiresConsent })
        }}
      />
    </>
  )
}
