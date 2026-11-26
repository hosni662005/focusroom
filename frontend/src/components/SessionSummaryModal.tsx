import { Award, CheckCircle2, Clock } from 'lucide-react'
import type { SessionSummary } from '../types/focusroom'

interface SessionSummaryModalProps {
  summary: SessionSummary | null
  isHost: boolean
  onReturnToLobby: () => void
}

export function SessionSummaryModal({
  summary,
  isHost,
  onReturnToLobby,
}: SessionSummaryModalProps) {
  if (!summary) return null

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card summary-modal">
        <div className="summary-header">
          <Award size={28} className="accent-icon" />
          <div>
            <h2>Résumé de la session</h2>
            <p className="muted">
              {summary.roomTitle} · Code <code>{summary.roomCode}</code>
            </p>
          </div>
        </div>

        <div className="summary-kpis">
          <div className="kpi-box">
            <Clock size={18} />
            <strong>{summary.me.focusMinutes} min</strong>
            <span>Vos minutes de concentration</span>
          </div>
          <div className="kpi-box">
            <CheckCircle2 size={18} />
            <strong>
              {summary.me.tasksDone} / {summary.me.tasksAssigned}
            </strong>
            <span>Vos tâches terminées</span>
          </div>
          <div className="kpi-box">
            <Award size={18} />
            <strong>{summary.completedFocusCycles}</strong>
            <span>Cycles complétés</span>
          </div>
        </div>

        {isHost && summary.participants.length > 0 && (
          <div className="summary-table-wrap">
            <h4>Bilan du groupe</h4>
            <table className="summary-table">
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Minutes de focus</th>
                  <th>Tâches terminées</th>
                </tr>
              </thead>
              <tbody>
                {summary.participants.map((p) => (
                  <tr key={p.userId}>
                    <td>
                      {p.name} {p.role === 'host' ? '(Hôte)' : ''}
                    </td>
                    <td>{p.focusMinutes} min</td>
                    <td>
                      {p.tasksDone} / {p.tasksAssigned}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <button type="button" className="btn primary full" onClick={onReturnToLobby}>
          Retour à l’accueil
        </button>
      </div>
    </div>
  )
}
