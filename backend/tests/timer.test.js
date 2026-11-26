import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceTimerPhase,
  createDefaultTimerState,
  getRemainingMs,
  normalizeTimerConfig,
  pauseTimer,
  resetTimer,
  startOrResumeTimer,
} from '../src/timer.js'

test('normalizeTimerConfig supports classic, deep_work, and custom presets', () => {
  const classic = normalizeTimerConfig({ preset: 'classic' })
  assert.equal(classic.ok, true)
  assert.deepEqual(classic.config, {
    preset: 'classic',
    focusMin: 25,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
  })

  const deepWork = normalizeTimerConfig({ preset: 'deep_work' })
  assert.equal(deepWork.ok, true)
  assert.deepEqual(deepWork.config, {
    preset: 'deep_work',
    focusMin: 50,
    breakMin: 10,
    longBreakMin: 20,
    cycles: 3,
  })

  const invalidCustom = normalizeTimerConfig({
    preset: 'custom',
    focusMin: 0,
    breakMin: 5,
    longBreakMin: 15,
    cycles: 4,
  })
  assert.equal(invalidCustom.ok, false)
})

test('start, pause, resume, and reset preserve accurate server timing', () => {
  const roomConfig = { focusMin: 25, breakMin: 5, longBreakMin: 15, cycles: 4 }
  let timer = createDefaultTimerState(roomConfig)
  assert.equal(timer.phase, 'idle')

  const t0 = 1_000_000
  timer = startOrResumeTimer(timer, roomConfig, t0)
  assert.equal(timer.phase, 'focus')
  assert.equal(timer.cycleCount, 1)
  assert.equal(getRemainingMs(timer, t0 + 10_000), 25 * 60_000 - 10_000)

  timer = pauseTimer(timer, t0 + 60_000)
  assert.equal(timer.paused, true)
  assert.equal(timer.remainingWhenPaused, 24 * 60_000)
  // Time passing while paused does not decrease remaining
  assert.equal(getRemainingMs(timer, t0 + 120_000), 24 * 60_000)

  timer = startOrResumeTimer(timer, roomConfig, t0 + 120_000)
  assert.equal(timer.paused, false)
  assert.equal(getRemainingMs(timer, t0 + 130_000), 24 * 60_000 - 10_000)

  const reset = resetTimer(timer, roomConfig, t0 + 180_000)
  assert.equal(reset.timer.phase, 'idle')
  assert.equal(reset.timer.cycleCount, 0)
  assert.equal(reset.focusMsGained, 120_000)
  assert.equal(reset.timer.totalFocusMs, 120_000)
})

test('advanceTimerPhase triggers long break after configured number of focus cycles', () => {
  const roomConfig = { focusMin: 25, breakMin: 5, longBreakMin: 15, cycles: 2 }
  let timer = createDefaultTimerState(roomConfig)
  let now = 1_000_000

  timer = startOrResumeTimer(timer, roomConfig, now)
  // Cycle 1 focus -> short_break
  now += 25 * 60_000
  let step = advanceTimerPhase(timer, roomConfig, now)
  assert.equal(step.timer.phase, 'short_break')
  assert.equal(step.timer.completedFocusCycles, 1)

  // Short break -> Cycle 2 focus
  now += 5 * 60_000
  step = advanceTimerPhase(step.timer, roomConfig, now)
  assert.equal(step.timer.phase, 'focus')
  assert.equal(step.timer.cycleCount, 2)

  // Cycle 2 focus -> long_break (because cycles = 2)
  now += 25 * 60_000
  step = advanceTimerPhase(step.timer, roomConfig, now)
  assert.equal(step.timer.phase, 'long_break')
  assert.equal(step.timer.completedFocusCycles, 2)
  assert.equal(step.timer.totalFocusMs, 50 * 60_000)
})
