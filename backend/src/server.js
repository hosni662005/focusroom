import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { loadConfig } from './config.js'
import { createSupabaseService } from './supabase.js'
import { createLiveKitService } from './livekit.js'
import { createMemoryRepository, createRoomStore, createSupabaseRepository } from './store.js'
import { createApiRouter } from './routes.js'
import { registerSocketHandlers } from './socketHandlers.js'

/**
 * Builds the Express app, HTTP server, and Socket.IO instance.
 * Exported as a factory for integration testing.
 */
export function createFocusRoomServer(options = {}) {
  const config = options.config || loadConfig()
  const supabaseService = options.supabaseService || createSupabaseService(config)
  const livekitService = options.livekitService || createLiveKitService(config)
  const repository =
    options.repository ||
    (supabaseService.configured
      ? createSupabaseRepository(supabaseService.client)
      : createMemoryRepository())
  const store = options.store || createRoomStore(repository)

  const app = express()
  app.use(
    cors({
      origin: config.clientOrigins,
      credentials: true,
    }),
  )
  app.use(express.json())
  app.use(createApiRouter({ config, supabaseService, livekitService, store }))

  const httpServer = createServer(app)
  const io = new Server(httpServer, {
    cors: {
      origin: config.clientOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  })

  registerSocketHandlers(io, {
    store,
    supabaseService,
    livekitService,
    disconnectGraceMs: options.disconnectGraceMs ?? 120_000,
  })

  return { app, httpServer, io, store, config }
}

const isMainModule =
  import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('server.js')

if (isMainModule) {
  const { httpServer, config } = createFocusRoomServer()
  if (!config.supabaseConfigured) {
    console.warn(
      '[FocusRoom] Avertissement : SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants dans backend/.env',
    )
  }
  if (!config.livekitConfigured) {
    console.warn(
      '[FocusRoom] Avertissement : LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET manquants dans backend/.env',
    )
  }
  httpServer.listen(config.port, () => {
    console.log(`FocusRoom backend listening on port ${config.port}`)
  })
}
