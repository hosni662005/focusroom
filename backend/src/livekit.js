import { AccessToken, RoomServiceClient } from 'livekit-server-sdk'

function toHttpUrl(livekitUrl) {
  return livekitUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:')
}

/**
 * Wraps LiveKit token generation and server-side moderation controls.
 */
export function createLiveKitService(config) {
  if (!config.livekitConfigured) {
    return {
      configured: false,
      async createParticipantToken() {
        throw new Error(
          'LiveKit n’est pas encore configuré. Renseignez LIVEKIT_URL, LIVEKIT_API_KEY et LIVEKIT_API_SECRET dans backend/.env.',
        )
      },
      async muteParticipantAudio() {},
      async removeParticipant() {},
    }
  }

  const httpUrl = toHttpUrl(config.livekitUrl)
  const roomService = new RoomServiceClient(
    httpUrl,
    config.livekitApiKey,
    config.livekitApiSecret,
  )

  async function createParticipantToken({ roomCode, user, isHost }) {
    const at = new AccessToken(config.livekitApiKey, config.livekitApiSecret, {
      identity: user.id,
      name: user.name,
      ttl: '2h',
      metadata: JSON.stringify({ role: isHost ? 'host' : 'participant' }),
    })

    at.addGrant({
      roomJoin: true,
      room: roomCode,
      roomCreate: isHost,
      roomAdmin: isHost,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      canUpdateOwnMetadata: true,
    })

    return {
      token: await at.toJwt(),
      url: config.livekitUrl,
    }
  }

  async function muteParticipantAudio({ roomCode, userId, muted }) {
    try {
      const participant = await roomService.getParticipant(roomCode, userId)
      const audioTracks = (participant.tracks || []).filter(
        (track) => track.source === 2 || track.type === 0,
      )
      await Promise.all(
        audioTracks.map((track) =>
          roomService.mutePublishedTrack(roomCode, userId, track.sid, muted),
        ),
      )
    } catch (err) {
      // Participant may not be joined to LiveKit yet; socket state still enforces UI & lock
      console.warn(`LiveKit mute ignoré pour ${userId}:`, err?.message || err)
    }
  }

  async function removeParticipant({ roomCode, userId }) {
    try {
      await roomService.removeParticipant(roomCode, userId)
    } catch (err) {
      console.warn(`LiveKit removeParticipant ignoré pour ${userId}:`, err?.message || err)
    }
  }

  return {
    configured: true,
    createParticipantToken,
    muteParticipantAudio,
    removeParticipant,
  }
}
