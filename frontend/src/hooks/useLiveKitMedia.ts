import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type ParticipantTrackPermission,
  type RemoteParticipant,
  type RemoteTrackPublication,
} from 'livekit-client'
import { fetchLiveKitTokenApi } from '../lib/api'

interface UseLiveKitMediaOptions {
  accessToken: string | null
  roomCode: string | null
  hostId: string | null
  isHost: boolean
  consentAccepted: boolean
  viewingScreenUserId: string | null
  micOverrideSignal: { muted: boolean; locked: boolean; seq: number } | null
  reportMediaState: (state: {
    micMuted?: boolean
    screenSharing?: boolean
    stoppedByUser?: boolean
  }) => Promise<boolean>
  onMediaNotice: (tone: 'info' | 'warn' | 'error' | 'success', msg: string) => void
}

export function useLiveKitMedia({
  accessToken,
  roomCode,
  hostId,
  isHost,
  consentAccepted,
  viewingScreenUserId,
  micOverrideSignal,
  reportMediaState,
  onMediaNotice,
}: UseLiveKitMediaOptions) {
  const lkRoomRef = useRef<Room | null>(null)
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected,
  )
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [micEnabled, setMicEnabled] = useState(false)
  const [screenEnabled, setScreenEnabled] = useState(false)
  const [cameraTracks, setCameraTracks] = useState<Map<string, Track>>(new Map())
  const [audioTracks, setAudioTracks] = useState<Map<string, Track>>(new Map())
  const [viewedScreenTrack, setViewedScreenTrack] = useState<Track | null>(null)

  const viewingScreenRef = useRef(viewingScreenUserId)
  viewingScreenRef.current = viewingScreenUserId

  const isHostRef = useRef(isHost)
  isHostRef.current = isHost

  const hostIdRef = useRef(hostId)
  hostIdRef.current = hostId

  const reportMediaStateRef = useRef(reportMediaState)
  reportMediaStateRef.current = reportMediaState

  const onMediaNoticeRef = useRef(onMediaNotice)
  onMediaNoticeRef.current = onMediaNotice

  const syncTrackPermissions = useCallback((lkRoom: Room) => {
    if (isHostRef.current || !hostIdRef.current) {
      lkRoom.localParticipant.setTrackSubscriptionPermissions(true)
      return
    }

    const pubs = Array.from(lkRoom.localParticipant.trackPublications.values())
    const hasScreen = pubs.some((p) => p.source === Track.Source.ScreenShare && p.trackSid)
    if (!hasScreen) {
      lkRoom.localParticipant.setTrackSubscriptionPermissions(true)
      return
    }

    const nonScreenSids = pubs
      .filter((p) => p.source !== Track.Source.ScreenShare && p.trackSid)
      .map((p) => p.trackSid as string)

    const permissions: ParticipantTrackPermission[] = [
      {
        participantIdentity: hostIdRef.current,
        allowAll: true,
      },
    ]

    lkRoom.remoteParticipants.forEach((remote) => {
      if (remote.identity !== hostIdRef.current) {
        permissions.push({
          participantIdentity: remote.identity,
          allowAll: false,
          allowedTrackSids: nonScreenSids,
        })
      }
    })

    lkRoom.localParticipant.setTrackSubscriptionPermissions(false, permissions)
  }, [])

  const rebuildTracksState = useCallback((lkRoom: Room) => {
    const nextCams = new Map<string, Track>()
    const nextAudio = new Map<string, Track>()
    let nextScreen: Track | null = null

    const localCam = lkRoom.localParticipant.getTrackPublication(Track.Source.Camera)?.track
    if (localCam) {
      nextCams.set(lkRoom.localParticipant.identity, localCam)
    }

    lkRoom.remoteParticipants.forEach((remote: RemoteParticipant) => {
      remote.trackPublications.forEach((pub: RemoteTrackPublication) => {
        if (!pub.track) return
        if (pub.source === Track.Source.Camera) {
          nextCams.set(remote.identity, pub.track)
        } else if (pub.source === Track.Source.Microphone) {
          nextAudio.set(remote.identity, pub.track)
        } else if (
          pub.source === Track.Source.ScreenShare &&
          isHostRef.current &&
          viewingScreenRef.current === remote.identity
        ) {
          nextScreen = pub.track
        }
      })
    })

    setCameraTracks(nextCams)
    setAudioTracks(nextAudio)
    setViewedScreenTrack(nextScreen)
  }, [])

  const applySubscriptionPolicy = useCallback((lkRoom: Room) => {
    lkRoom.remoteParticipants.forEach((remote) => {
      remote.trackPublications.forEach((pub) => {
        if (pub.source === Track.Source.ScreenShare) {
          const shouldSubscribe =
            isHostRef.current && viewingScreenRef.current === remote.identity
          if (pub.isDesired !== shouldSubscribe) {
            pub.setSubscribed(shouldSubscribe)
          }
        } else if (
          pub.source === Track.Source.Camera ||
          pub.source === Track.Source.Microphone ||
          pub.source === Track.Source.ScreenShareAudio
        ) {
          if (!pub.isDesired) {
            pub.setSubscribed(true)
          }
        }
      })
    })
  }, [])

  // Connect to LiveKit once consent is accepted
  useEffect(() => {
    if (!accessToken || !roomCode || !consentAccepted) {
      return
    }

    let cancelled = false
    const lkRoom = new Room({
      adaptiveStream: true,
      dynacast: true,
    })
    lkRoomRef.current = lkRoom

    const handleRefresh = () => {
      if (cancelled) return
      applySubscriptionPolicy(lkRoom)
      rebuildTracksState(lkRoom)
    }

    lkRoom.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (!cancelled) setConnectionState(state)
    })

    lkRoom.on(RoomEvent.ParticipantConnected, () => {
      syncTrackPermissions(lkRoom)
      handleRefresh()
    })

    lkRoom.on(RoomEvent.ParticipantDisconnected, () => {
      handleRefresh()
    })

    lkRoom.on(RoomEvent.TrackPublished, (pub) => {
      if (
        pub.source === Track.Source.Camera ||
        pub.source === Track.Source.Microphone ||
        pub.source === Track.Source.ScreenShareAudio
      ) {
        pub.setSubscribed(true)
      } else if (pub.source === Track.Source.ScreenShare) {
        handleRefresh()
      }
    })

    lkRoom.on(RoomEvent.TrackSubscribed, () => {
      handleRefresh()
    })

    lkRoom.on(RoomEvent.TrackUnsubscribed, () => {
      handleRefresh()
    })

    lkRoom.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
      syncTrackPermissions(lkRoom)
      if (pub.source === Track.Source.ScreenShare) {
        setScreenEnabled(true)
        reportMediaStateRef.current({ screenSharing: true }).catch(() => {})
      }
      handleRefresh()
    })

    lkRoom.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
      syncTrackPermissions(lkRoom)
      if (pub.source === Track.Source.ScreenShare) {
        setScreenEnabled(false)
        reportMediaStateRef.current({ screenSharing: false, stoppedByUser: true }).catch(() => {})
      } else if (pub.source === Track.Source.Camera) {
        setCameraEnabled(false)
      } else if (pub.source === Track.Source.Microphone) {
        setMicEnabled(false)
        reportMediaStateRef.current({ micMuted: true }).catch(() => {})
      }
      handleRefresh()
    })

    async function connectLiveKit() {
      try {
        setConnectionState(ConnectionState.Connecting)
        const { token, url } = await fetchLiveKitTokenApi(accessToken!, roomCode!)
        if (cancelled) return
        await lkRoom.connect(url, token, { autoSubscribe: false })
        if (cancelled) {
          await lkRoom.disconnect()
          return
        }
        applySubscriptionPolicy(lkRoom)
        syncTrackPermissions(lkRoom)
        rebuildTracksState(lkRoom)

        try {
          await lkRoom.localParticipant.setCameraEnabled(true)
          setCameraEnabled(true)
        } catch {
          setCameraEnabled(false)
        }
        try {
          await lkRoom.localParticipant.setMicrophoneEnabled(true)
          setMicEnabled(true)
          await reportMediaStateRef.current({ micMuted: false })
        } catch {
          setMicEnabled(false)
          await reportMediaStateRef.current({ micMuted: true })
        }

        if (!isHostRef.current) {
          try {
            await lkRoom.localParticipant.setScreenShareEnabled(true, {
              audio: false,
              selfBrowserSurface: 'exclude',
            })
            setScreenEnabled(true)
            await reportMediaStateRef.current({ screenSharing: true })
          } catch {
            onMediaNoticeRef.current(
              'info',
              'Partage d’écran non activé pour l’instant. Vous pouvez le lancer avec « Partager mon écran ».',
            )
          }
        }
      } catch (err) {
        if (!cancelled) {
          setConnectionState(ConnectionState.Disconnected)
          onMediaNoticeRef.current(
            'warn',
            err instanceof Error
              ? err.message
              : 'LiveKit indisponible — la salle continue en mode minuteur/chat/tâches.',
          )
        }
      }
    }

    connectLiveKit()

    return () => {
      cancelled = true
      lkRoom.removeAllListeners()
      lkRoom.disconnect().catch(() => {})
      lkRoomRef.current = null
      setConnectionState(ConnectionState.Disconnected)
      setCameraEnabled(false)
      setMicEnabled(false)
      setScreenEnabled(false)
      setCameraTracks(new Map())
      setAudioTracks(new Map())
      setViewedScreenTrack(null)
    }
  }, [
    accessToken,
    roomCode,
    consentAccepted,
    applySubscriptionPolicy,
    rebuildTracksState,
    syncTrackPermissions,
  ])

  // Update screen share subscription whenever host opens/closes a participant screen
  useEffect(() => {
    const lkRoom = lkRoomRef.current
    if (!lkRoom) return
    applySubscriptionPolicy(lkRoom)
    rebuildTracksState(lkRoom)
  }, [viewingScreenUserId, applySubscriptionPolicy, rebuildTracksState])

  // Apply host mute/lock overrides locally
  useEffect(() => {
    const lkRoom = lkRoomRef.current
    if (!lkRoom || !micOverrideSignal) return
    if (micOverrideSignal.muted) {
      lkRoom.localParticipant
        .setMicrophoneEnabled(false)
        .then(() => setMicEnabled(false))
        .catch(() => {})
    }
  }, [micOverrideSignal])

  const toggleCamera = useCallback(async () => {
    const lkRoom = lkRoomRef.current
    if (!lkRoom || lkRoom.state !== ConnectionState.Connected) {
      onMediaNoticeRef.current('warn', 'Connexion vidéo LiveKit non établie.')
      return
    }
    const next = !cameraEnabled
    try {
      await lkRoom.localParticipant.setCameraEnabled(next)
      setCameraEnabled(next)
      rebuildTracksState(lkRoom)
    } catch {
      onMediaNoticeRef.current('error', 'Impossible d’accéder à la caméra.')
    }
  }, [cameraEnabled, rebuildTracksState])

  const toggleMic = useCallback(async () => {
    const lkRoom = lkRoomRef.current
    const next = !micEnabled
    const allowedByServer = await reportMediaStateRef.current({ micMuted: !next })
    if (!allowedByServer) return
    if (!lkRoom || lkRoom.state !== ConnectionState.Connected) {
      onMediaNoticeRef.current('warn', 'Connexion audio LiveKit non établie.')
      return
    }
    try {
      await lkRoom.localParticipant.setMicrophoneEnabled(next)
      setMicEnabled(next)
    } catch {
      onMediaNoticeRef.current('error', 'Impossible d’accéder au microphone.')
    }
  }, [micEnabled])

  const toggleScreenShare = useCallback(async () => {
    const lkRoom = lkRoomRef.current
    if (!lkRoom || lkRoom.state !== ConnectionState.Connected) {
      onMediaNoticeRef.current('warn', 'Connexion vidéo LiveKit non établie.')
      return
    }
    const next = !screenEnabled
    try {
      await lkRoom.localParticipant.setScreenShareEnabled(next, {
        audio: false,
        selfBrowserSurface: 'exclude',
      })
      setScreenEnabled(next)
      await reportMediaStateRef.current({ screenSharing: next, stoppedByUser: !next })
    } catch {
      if (next) {
        onMediaNoticeRef.current('info', 'Partage d’écran annulé.')
      }
    }
  }, [screenEnabled])

  return {
    connectionState,
    cameraEnabled,
    micEnabled,
    screenEnabled,
    cameraTracks,
    audioTracks,
    viewedScreenTrack,
    toggleCamera,
    toggleMic,
    toggleScreenShare,
  }
}
