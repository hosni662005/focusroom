import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, Lock, Plus, Trash2 } from 'lucide-react'
import type { RoomState, TaskStatus } from '../types/focusroom'

interface TasksPanelProps {
  room: RoomState
  isHost: boolean
  preselectedAssigneeId: string | null
  onCreateTask: (input: { title: string; description: string; assignedTo: string[] }) => Promise<boolean>
  onUpdateStatus: (taskId: string, status: TaskStatus) => Promise<boolean>
  onDeleteTask: (taskId: string) => Promise<boolean>
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  to_do: 'À faire',
  in_progress: 'En cours',
  done: 'Terminée',
}

export function TasksPanel({
  room,
  isHost,
  preselectedAssigneeId,
  onCreateTask,
  onUpdateStatus,
  onDeleteTask,
}: TasksPanelProps) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (preselectedAssigneeId) {
      setSelectedIds([preselectedAssigneeId])
    }
  }, [preselectedAssigneeId])

  const nameById = new Map(room.participants.map((p) => [p.userId, p.name]))

  function toggleAssignee(userId: string) {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    )
  }

  function selectEveryone() {
    const nonHostIds = room.participants
      .filter((p) => p.role !== 'host')
      .map((p) => p.userId)
    setSelectedIds(nonHostIds.length > 0 ? nonHostIds : room.participants.map((p) => p.userId))
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || selectedIds.length === 0) return
    setSubmitting(true)
    const ok = await onCreateTask({
      title: title.trim(),
      description: description.trim(),
      assignedTo: selectedIds,
    })
    if (ok) {
      setTitle('')
      setDescription('')
      setSelectedIds([])
    }
    setSubmitting(false)
  }

  return (
    <div className="panel-body">
      <div className="panel-subheader">
        <span className="privacy-note">
          <Lock size={13} />{' '}
          {isHost
            ? 'Vous voyez toutes les tâches ; chaque participant ne reçoit que les siennes.'
            : 'Seules les tâches qui vous sont attribuées sont visibles ici.'}
        </span>
      </div>

      {isHost && (
        <form className="task-form" onSubmit={handleCreate}>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nouvelle tâche à attribuer…"
            maxLength={140}
            required
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Détails (facultatif)"
            rows={2}
            maxLength={1000}
          />

          <div className="assignee-box">
            <div className="assignee-header">
              <span className="small muted">Attribuer à :</span>
              <button type="button" className="btn-link small" onClick={selectEveryone}>
                Tout le monde
              </button>
            </div>
            <div className="assignee-chips">
              {room.participants.map((p) => (
                <label
                  key={p.userId}
                  className={`chip-check ${selectedIds.includes(p.userId) ? 'active' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(p.userId)}
                    onChange={() => toggleAssignee(p.userId)}
                  />
                  <span>{p.name}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="btn primary full"
            disabled={submitting || !title.trim() || selectedIds.length === 0}
          >
            <Plus size={15} /> Attribuer la tâche
          </button>
        </form>
      )}

      <div className="task-list">
        {room.tasks.length === 0 ? (
          <p className="muted center-empty">
            {isHost ? 'Aucune tâche créée dans cette session.' : 'Aucune tâche attribuée pour le moment.'}
          </p>
        ) : (
          room.tasks.map((task) => (
            <div key={task.id} className={`task-card status-${task.status}`}>
              <div className="task-card-top">
                <strong className={task.status === 'done' ? 'strike' : ''}>
                  {task.status === 'done' && <CheckCircle2 size={14} className="inline-check" />}
                  {task.title}
                </strong>
                {isHost && (
                  <button
                    type="button"
                    className="btn-icon-danger"
                    onClick={() => onDeleteTask(task.id)}
                    title="Supprimer la tâche"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              {task.description && <p className="task-desc">{task.description}</p>}

              {isHost && (
                <div className="small muted">
                  Pour :{' '}
                  {task.assignedTo.map((id) => nameById.get(id) || 'Participant').join(', ')}
                </div>
              )}

              <div className="task-status-pills">
                {(['to_do', 'in_progress', 'done'] as TaskStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`status-pill-btn ${task.status === st ? `active ${st}` : ''}`}
                    onClick={() => onUpdateStatus(task.id, st)}
                  >
                    {STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
