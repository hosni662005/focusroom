import express from 'express'
import { buildRoomViewForUser } from './permissions.js'

/**
 * Express middleware verifying Supabase JWT access token on protected API routes.
 */
export function createAuthMiddleware(supabaseService) {
  return async function requireAuth(req, res, next) {
    try {
      const authHeader = req.headers.authorization || ''
      const user = await supabaseService.verifyAccessToken(authHeader)
      if (!user) {
        return res.status(401).json({ error: 'Authentification requise.' })
      }
      req.user = user
      return next()
    } catch (err) {
      return res.status(503).json({ error: err?.message || 'Service d’authentification indisponible.' })
    }
  }
}

/**
 * Registers REST API routes for FocusRoom.
 */
export function createApiRouter({ config, supabaseService, livekitService, store }) {
  const router = express.Router()
  const requireAuth = createAuthMiddleware(supabaseService)

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      supabaseConfigured: config.supabaseConfigured,
      livekitConfigured: config.livekitConfigured,
      serverTime: Date.now(),
    })
  })

  router.get('/api/me', requireAuth, (req, res) => {
    res.json({ user: req.user })
  })

  router.get('/api/sessions', requireAuth, async (req, res) => {
    try {
      const sessions = await store.repository.listUserSessions(req.user.id)
      res.json({ sessions })
    } catch (err) {
      res.status(500).json({ error: err?.message || 'Impossible de charger l’historique.' })
    }
  })

  router.post('/api/rooms', requireAuth, async (req, res) => {
    try {
      const result = await store.createRoom({
        hostUser: req.user,
        title: req.body?.title,
        preset: req.body?.preset,
        focusMin: req.body?.focusMin,
        breakMin: req.body?.breakMin,
        longBreakMin: req.body?.longBreakMin,
        cycles: req.body?.cycles,
        password: req.body?.password,
        muteChatInFocus: req.body?.muteChatInFocus,
        muteMicInFocus: req.body?.muteMicInFocus,
        maxParticipants: req.body?.maxParticipants,
      })
      if (!result.ok) {
        return res.status(400).json({ error: result.error })
      }
      return res.status(201).json({
        room: buildRoomViewForUser(result.room, req.user.id),
      })
    } catch (err) {
      return res.status(500).json({ error: err?.message || 'Erreur lors de la création de la salle.' })
    }
  })

  router.get('/api/rooms/:code/preview', requireAuth, async (req, res) => {
    try {
      const room = await store.getRoom(req.params.code)
      if (!room) {
        return res.status(404).json({ error: 'Salle introuvable.' })
      }
      const existing = room.participants.find((p) => p.userId === req.user.id)
      const host = room.participants.find((p) => p.userId === room.hostId)
      return res.json({
        code: room.code,
        title: room.title,
        hasPassword: room.hasPassword,
        hostName: host?.name || 'Hôte',
        participantCount: room.participants.filter((p) => !p.kicked).length,
        maxParticipants: room.maxParticipants,
        endedAt: room.endedAt,
        alreadyJoined: Boolean(existing && !existing.kicked),
        consentAccepted: Boolean(existing?.consentAcceptedAt),
        kicked: Boolean(existing?.kicked),
        isHost: room.hostId === req.user.id,
      })
    } catch (err) {
      return res.status(500).json({ error: err?.message || 'Erreur lors du chargement de la salle.' })
    }
  })

  router.post('/api/rooms/:code/join', requireAuth, async (req, res) => {
    try {
      const result = await store.joinRoom({
        code: req.params.code,
        user: req.user,
        password: req.body?.password,
      })
      if (!result.ok) {
        const status = result.kicked ? 403 : result.requiresPassword ? 401 : 400
        return res.status(status).json({
          error: result.error,
          requiresPassword: Boolean(result.requiresPassword),
          kicked: Boolean(result.kicked),
        })
      }
      return res.json({
        room: buildRoomViewForUser(result.room, req.user.id),
        requiresConsent:
          result.room.hostId !== req.user.id && !result.participant.consentAcceptedAt,
      })
    } catch (err) {
      return res.status(500).json({ error: err?.message || 'Impossible de rejoindre la salle.' })
    }
  })

  router.post('/api/rooms/:code/consent', requireAuth, async (req, res) => {
    try {
      const room = await store.getRoom(req.params.code)
      if (!room) {
        return res.status(404).json({ error: 'Salle introuvable.' })
      }
      const participant = room.participants.find((p) => p.userId === req.user.id && !p.kicked)
      if (!participant) {
        return res.status(403).json({ error: 'Vous devez d’abord rejoindre la salle.' })
      }
      participant.consentAcceptedAt = new Date().toISOString()
      await store.repository.upsertParticipant(room.id, participant)
      return res.json({ ok: true, consentAcceptedAt: participant.consentAcceptedAt })
    } catch (err) {
      return res.status(500).json({ error: err?.message || 'Erreur lors de l’enregistrement du consentement.' })
    }
  })

  router.post('/api/rooms/:code/livekit-token', requireAuth, async (req, res) => {
    try {
      const room = await store.getRoom(req.params.code)
      if (!room) {
        return res.status(404).json({ error: 'Salle introuvable.' })
      }
      const participant = room.participants.find((p) => p.userId === req.user.id)
      if (!participant || participant.kicked) {
        return res.status(403).json({ error: 'Accès vidéo refusé pour cette salle.' })
      }
      const isRoomHost = room.hostId === req.user.id
      if (!isRoomHost && !participant.consentAcceptedAt) {
        return res.status(403).json({
          error: 'Vous devez accepter l’écran de consentement avant d’activer la vidéo.',
        })
      }
      const lk = await livekitService.createParticipantToken({
        roomCode: room.code,
        user: req.user,
        isHost: isRoomHost,
      })
      return res.json(lk)
    } catch (err) {
      return res.status(503).json({ error: err?.message || 'Impossible de générer le jeton vidéo.' })
    }
  })

  return router
}
