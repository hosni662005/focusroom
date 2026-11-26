export const TIMER_PRESETS = {
  classic: {
    key: 'classic',
    label: 'Classique',
    focusMin: 25,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
  },
  deep_work: {
    key: 'deep_work',
    label: 'Travail en profondeur',
    focusMin: 50,
    breakMin: 10,
    longBreakMin: 20,
    cycles: 3,
  },
  custom: {
    key: 'custom',
    label: 'Personnalisé',
    focusMin: 25,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
  },
}

const MINUTE_MS = 60_000

/**
 * Validates and normalizes timer configuration values from a preset or custom input.
 * @param {object} input
 * @returns {{ ok: true, config: { preset: string, focusMin: number, breakMin: number, longBreakMin: number, cycles: number } } | { ok: false, error: string }}
 */
export function normalizeTimerConfig(input = {}) {
  const presetKey = input.preset || 'classic'
  if (!Object.hasOwn(TIMER_PRESETS, presetKey)) {
    return { ok: false, error: 'Préréglage de minuteur invalide.' }
  }

  if (presetKey !== 'custom') {
    const preset = TIMER_PRESETS[presetKey]
    return {
      ok: true,
      config: {
        preset: presetKey,
        focusMin: preset.focusMin,
        breakMin: preset.breakMin,
        longBreakMin: preset.longBreakMin,
        cycles: preset.cycles,
      },
    }
  }

  const focusMin = Math.round(Number(input.focusMin))
  const breakMin = Math.round(Number(input.breakMin))
  const longBreakMin = Math.round(Number(input.longBreakMin))
  const cycles = Math.round(Number(input.cycles))

  if (!Number.isFinite(focusMin) || focusMin < 1 || focusMin > 180) {
    return { ok: false, error: 'La durée de concentration doit être entre 1 et 180 minutes.' }
  }
  if (!Number.isFinite(breakMin) || breakMin < 1 || breakMin > 60) {
    return { ok: false, error: 'La pause courte doit être entre 1 et 60 minutes.' }
  }
  if (!Number.isFinite(longBreakMin) || longBreakMin < 1 || longBreakMin > 90) {
    return { ok: false, error: 'La pause longue doit être entre 1 et 90 minutes.' }
  }
  if (!Number.isFinite(cycles) || cycles < 1 || cycles > 12) {
    return { ok: false, error: 'Le nombre de cycles doit être compris entre 1 et 12.' }
  }

  return {
    ok: true,
    config: { preset: 'custom', focusMin, breakMin, longBreakMin, cycles },
  }
}

/**
 * Creates the initial server-authoritative timer state for a room.
 */
export function createDefaultTimerState(roomConfig) {
  return {
    phase: 'idle',
    phaseStartedAt: null,
    phaseDuration: roomConfig.focusMin * MINUTE_MS,
    paused: false,
    remainingWhenPaused: null,
    cycleCount: 0,
    completedFocusCycles: 0,
    totalFocusMs: 0,
  }
}

export function getPhaseDurationMs(phase, roomConfig) {
  if (phase === 'short_break') return roomConfig.breakMin * MINUTE_MS
  if (phase === 'long_break') return roomConfig.longBreakMin * MINUTE_MS
  return roomConfig.focusMin * MINUTE_MS
}

/**
 * Computes remaining milliseconds using server timestamps.
 */
export function getRemainingMs(timer, nowMs = Date.now()) {
  if (timer.phase === 'idle') {
    return timer.phaseDuration
  }
  if (timer.paused) {
    return Math.max(0, timer.remainingWhenPaused ?? 0)
  }
  if (!timer.phaseStartedAt) {
    return timer.phaseDuration
  }
  return Math.max(0, timer.phaseDuration - (nowMs - timer.phaseStartedAt))
}

/**
 * Computes how many milliseconds of focus have elapsed in the active focus phase.
 */
export function getActiveFocusElapsedMs(timer, nowMs = Date.now()) {
  if (timer.phase !== 'focus') return 0
  const remaining = getRemainingMs(timer, nowMs)
  return Math.max(0, timer.phaseDuration - remaining)
}

/**
 * Starts the timer from idle or resumes a paused phase.
 */
export function startOrResumeTimer(timer, roomConfig, nowMs = Date.now()) {
  if (timer.phase === 'idle') {
    const duration = getPhaseDurationMs('focus', roomConfig)
    return {
      ...timer,
      phase: 'focus',
      phaseStartedAt: nowMs,
      phaseDuration: duration,
      paused: false,
      remainingWhenPaused: null,
      cycleCount: Math.max(1, timer.cycleCount + 1),
    }
  }

  if (!timer.paused) {
    return timer
  }

  const remaining = Math.max(0, timer.remainingWhenPaused ?? timer.phaseDuration)
  return {
    ...timer,
    phaseStartedAt: nowMs - (timer.phaseDuration - remaining),
    paused: false,
    remainingWhenPaused: null,
  }
}

/**
 * Freezes an active timer phase and captures remaining milliseconds.
 */
export function pauseTimer(timer, nowMs = Date.now()) {
  if (timer.phase === 'idle' || timer.paused) {
    return timer
  }
  return {
    ...timer,
    paused: true,
    remainingWhenPaused: getRemainingMs(timer, nowMs),
  }
}

/**
 * Advances to the next Pomodoro phase (focus -> short_break/long_break -> focus).
 * Also returns focusMsGained so the caller can credit session statistics.
 */
export function advanceTimerPhase(timer, roomConfig, nowMs = Date.now()) {
  const focusMsGained = getActiveFocusElapsedMs(timer, nowMs)
  let nextPhase = 'focus'
  let nextCycleCount = timer.cycleCount
  let nextCompletedFocusCycles = timer.completedFocusCycles

  if (timer.phase === 'idle') {
    nextPhase = 'focus'
    nextCycleCount = Math.max(1, timer.cycleCount + 1)
  } else if (timer.phase === 'focus') {
    nextCompletedFocusCycles += 1
    const cyclesPerLongBreak = Math.max(1, roomConfig.cycles || 4)
    nextPhase =
      nextCompletedFocusCycles % cyclesPerLongBreak === 0 ? 'long_break' : 'short_break'
  } else {
    nextPhase = 'focus'
    nextCycleCount += 1
  }

  const nextDuration = getPhaseDurationMs(nextPhase, roomConfig)
  return {
    focusMsGained,
    timer: {
      phase: nextPhase,
      phaseStartedAt: nowMs,
      phaseDuration: nextDuration,
      paused: false,
      remainingWhenPaused: null,
      cycleCount: nextCycleCount,
      completedFocusCycles: nextCompletedFocusCycles,
      totalFocusMs: (timer.totalFocusMs || 0) + focusMsGained,
    },
  }
}

/**
 * Resets the timer back to idle at the start of the cycle while preserving totalFocusMs.
 */
export function resetTimer(timer, roomConfig, nowMs = Date.now()) {
  const focusMsGained = getActiveFocusElapsedMs(timer, nowMs)
  return {
    focusMsGained,
    timer: {
      phase: 'idle',
      phaseStartedAt: null,
      phaseDuration: getPhaseDurationMs('focus', roomConfig),
      paused: false,
      remainingWhenPaused: null,
      cycleCount: 0,
      completedFocusCycles: 0,
      totalFocusMs: (timer.totalFocusMs || 0) + focusMsGained,
    },
  }
}

/**
 * Updates idle timer duration when the host edits room preset/durations.
 */
export function applyRoomConfigToTimer(timer, roomConfig) {
  if (timer.phase !== 'idle') {
    return timer
  }
  return {
    ...timer,
    phaseDuration: getPhaseDurationMs('focus', roomConfig),
  }
}

/**
 * Produces the synchronized timer payload sent to clients.
 */
export function buildTimerSnapshot(timer, nowMs = Date.now()) {
  return {
    phase: timer.phase,
    phaseStartedAt: timer.phaseStartedAt,
    phaseDuration: timer.phaseDuration,
    paused: Boolean(timer.paused),
    remainingWhenPaused: timer.paused ? Math.max(0, timer.remainingWhenPaused ?? 0) : null,
    cycleCount: timer.cycleCount || 0,
    completedFocusCycles: timer.completedFocusCycles || 0,
    totalFocusMs: timer.totalFocusMs || 0,
    serverTime: nowMs,
  }
}
