import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Lock, Send, VolumeX } from 'lucide-react'
import type { RoomState } from '../types/focusroom'

interface ChatPanelProps {
  room: RoomState
  currentUserId: string
  isHost: boolean
  selectedDmUserId: string | null
  onSelectDmUserId: (userId: string | null) => void
  onSendMessage: (text: string, recipientId: string | null) => Promise<boolean>
}

export function ChatPanel({
  room,
  currentUserId,
  isHost,
  selectedDmUserId,
  onSelectDmUserId,
  onSendMessage,
}: ChatPanelProps) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listEndRef = useRef<HTMLDivElement | null>(null)

  const otherParticipants = room.participants.filter((p) => p.userId !== currentUserId)
  const nameById = new Map(room.participants.map((p) => [p.userId, p.name]))

  const isPublicMutedForMe =
    !isHost &&
    !selectedDmUserId &&
    room.muteChatInFocus &&
    room.timer.phase === 'focus'

  const filteredMessages = room.messages.filter((m) => {
    if (!selectedDmUserId) {
      return true
    }
    return (
      m.recipientId !== null &&
      ((m.senderId === currentUserId && m.recipientId === selectedDmUserId) ||
        (m.senderId === selectedDmUserId && m.recipientId === currentUserId))
    )
  })

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [filteredMessages.length])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || isPublicMutedForMe) return
    setSending(true)
    const ok = await onSendMessage(text.trim(), selectedDmUserId)
    if (ok) setText('')
    setSending(false)
  }

  return (
    <div className="panel-body chat-panel">
      <div className="chat-target-bar">
        <button
          type="button"
          className={`chip ${selectedDmUserId === null ? 'active' : ''}`}
          onClick={() => onSelectDmUserId(null)}
        >
          Chat public
        </button>

        {isHost ? (
          <select
            value={selectedDmUserId || ''}
            onChange={(e) => onSelectDmUserId(e.target.value || null)}
            aria-label="Envoyer un message privé à un participant"
          >
            <option value="">Message privé à…</option>
            {otherParticipants.map((p) => (
              <option key={p.userId} value={p.userId}>
                Privé → {p.name}
              </option>
            ))}
          </select>
        ) : (
          <button
            type="button"
            className={`chip ${selectedDmUserId === room.hostId ? 'active' : ''}`}
            onClick={() =>
              onSelectDmUserId(selectedDmUserId === room.hostId ? null : room.hostId)
            }
          >
            <Lock size={12} /> Privé (Hôte)
          </button>
        )}
      </div>

      {isPublicMutedForMe && (
        <div className="chat-mute-banner">
          <VolumeX size={15} />
          <span>
            Le chat public est en sourdine pendant la concentration. Vous pouvez toujours écrire en
            privé à l’hôte.
          </span>
        </div>
      )}

      <div className="chat-messages">
        {filteredMessages.length === 0 ? (
          <p className="muted center-empty">Aucun message pour le moment.</p>
        ) : (
          filteredMessages.map((msg) => {
            const isMine = msg.senderId === currentUserId
            const isPrivate = Boolean(msg.recipientId)
            const recipientName = msg.recipientId
              ? nameById.get(msg.recipientId) || 'Participant'
              : null

            return (
              <div
                key={msg.id}
                className={`chat-bubble ${isMine ? 'mine' : 'theirs'} ${isPrivate ? 'private' : ''}`}
              >
                <div className="chat-meta">
                  <strong>{isMine ? 'Vous' : msg.senderName}</strong>
                  {isPrivate && (
                    <span className="dm-tag">
                      <Lock size={10} /> Privé → {msg.recipientId === currentUserId ? 'Vous' : recipientName}
                    </span>
                  )}
                  <span className="chat-time">
                    {new Date(msg.createdAt).toLocaleTimeString('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p>{msg.text}</p>
              </div>
            )
          })
        )}
        <div ref={listEndRef} />
      </div>

      <form className="chat-input-row" onSubmit={handleSubmit}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={isPublicMutedForMe || sending}
          placeholder={
            isPublicMutedForMe
              ? 'Chat public coupé pendant la concentration…'
              : selectedDmUserId
                ? `Message privé à ${nameById.get(selectedDmUserId) || 'l’hôte'}…`
                : 'Message pour toute la salle…'
          }
          maxLength={2000}
        />
        <button
          type="submit"
          className="btn primary"
          disabled={isPublicMutedForMe || sending || !text.trim()}
          title="Envoyer"
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  )
}
