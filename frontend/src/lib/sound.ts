import type { TimerPhase } from '../types/focusroom'

const PHASE_LABELS: Record<TimerPhase, string> = {
  idle: 'Prêt',
  focus: 'Concentration',
  short_break: 'Pause courte',
  long_break: 'Pause longue',
}

export function getPhaseLabel(phase: TimerPhase): string {
  return PHASE_LABELS[phase] || phase
}

/**
 * Plays a pleasant Web Audio API chime when a Pomodoro phase changes.
 */
export function playPhaseChime(nextPhase: TimerPhase) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    const ctx = new AudioCtx()
    const notes = nextPhase === 'focus' ? [523.25, 659.25] : [659.25, 523.25, 392.0]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const startAt = ctx.currentTime + idx * 0.14
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, startAt)
      gain.gain.setValueAtTime(0.001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.12, startAt + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.38)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(startAt)
      osc.stop(startAt + 0.4)
    })
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

export function notifyPhaseChange(nextPhase: TimerPhase) {
  playPhaseChime(nextPhase)
  if (typeof Notification === 'undefined') return
  if (Notification.permission === 'granted') {
    const body =
      nextPhase === 'focus'
        ? 'C’est parti pour une nouvelle période de concentration.'
        : 'Temps de pause ! Détendez-vous et le chat public est ouvert.'
    new Notification(`FocusRoom — ${getPhaseLabel(nextPhase)}`, { body })
  }
}
