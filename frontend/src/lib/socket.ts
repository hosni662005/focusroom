import { io, type Socket } from 'socket.io-client'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/$/, '')

export function createFocusSocket(token: string): Socket {
  return io(API_BASE, {
    auth: { token },
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  })
}

export function emitSocketAck<T = { ok: boolean; error?: string }>(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<T> {
  return new Promise((resolve) => {
    socket.emit(event, payload ?? {}, (response: T) => {
      resolve(response)
    })
  })
}

export function measureClockOffset(socket: Socket): Promise<number> {
  return new Promise((resolve) => {
    const t0 = Date.now()
    socket.emit('time:ping', {}, (res?: { serverTime?: number }) => {
      const t1 = Date.now()
      if (!res?.serverTime) {
        resolve(0)
        return
      }
      const midpoint = (t0 + t1) / 2
      resolve(res.serverTime - midpoint)
    })
  })
}
