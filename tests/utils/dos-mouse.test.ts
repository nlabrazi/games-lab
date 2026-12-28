import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createDosDirectClickScheduler,
  DOS_DIRECT_CLICK_HOLD_MS,
  DOS_DIRECT_MOTION_SETTLE_MS,
  projectClientPointToCanvas,
} from '../../app/utils/dos-mouse'

describe('dos-mouse direct projection and DOSBox click timing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('projects viewport points linearly onto the full rendered WebGL canvas without virtual letterbox drift', () => {
    // Stretched 20:9 smartphone canvas (900x400) where js-dos native mc() wrongly applied a 130px letterbox
    const wideRect = { left: 0, top: 0, width: 900, height: 400 }

    expect(projectClientPointToCanvas(450, 200, wideRect)).toEqual({ x: 0.5, y: 0.5 })
    expect(projectClientPointToCanvas(90, 100, wideRect)).toEqual({ x: 0.1, y: 0.25 })
    expect(projectClientPointToCanvas(810, 300, wideRect)).toEqual({ x: 0.9, y: 0.75 })

    // Edge snapping for outer 1% pixels and clamping out-of-bounds taps
    expect(projectClientPointToCanvas(5, 2, wideRect)).toEqual({ x: 0, y: 0 })
    expect(projectClientPointToCanvas(896, 398, wideRect)).toEqual({ x: 1, y: 1 })
    expect(projectClientPointToCanvas(-50, 900, wideRect)).toEqual({ x: 0, y: 1 })

    // Offset canvas rect in portrait mode
    const offsetRect = { left: 20, top: 56, width: 360, height: 270 }
    expect(projectClientPointToCanvas(200, 191, offsetRect)).toEqual({ x: 0.5, y: 0.5 })

    // Degenerate or missing rects return null
    expect(projectClientPointToCanvas(10, 10, null)).toBeNull()
    expect(
      projectClientPointToCanvas(10, 10, { left: 0, top: 0, width: 0, height: 200 }),
    ).toBeNull()
  })

  it('waits the remaining settle time before pressing on ultra-fast taps and holds for DOSBox polling', () => {
    const events: string[] = []
    const scheduler = createDosDirectClickScheduler({
      move: (x, y) => events.push(`move:${x.toFixed(2)},${y.toFixed(2)}`),
      button: (btn, pressed) => events.push(`btn:${btn}:${pressed ? 'down' : 'up'}`),
    })

    scheduler.clickAt(0.25, 0.75, 0, { alreadySettledMs: 5 })
    expect(events).toEqual(['move:0.25,0.75'])

    // Before the remaining 25ms settle completes, button must not be pressed yet
    vi.advanceTimersByTime(DOS_DIRECT_MOTION_SETTLE_MS - 6)
    expect(events).toEqual(['move:0.25,0.75'])

    // Once settled, button presses at the exact coordinates
    vi.advanceTimersByTime(1)
    expect(events).toEqual(['move:0.25,0.75', 'move:0.25,0.75', 'btn:0:down'])

    // Releases cleanly after the hold window
    vi.advanceTimersByTime(DOS_DIRECT_CLICK_HOLD_MS)
    expect(events).toEqual(['move:0.25,0.75', 'move:0.25,0.75', 'btn:0:down', 'btn:0:up'])
  })

  it('clicks immediately when pointerdown already settled the cursor and safely cancels overlapping taps', () => {
    const events: string[] = []
    const scheduler = createDosDirectClickScheduler({
      move: (x, y) => events.push(`move:${x.toFixed(2)},${y.toFixed(2)}`),
      button: (btn, pressed) => events.push(`btn:${btn}:${pressed ? 'down' : 'up'}`),
    })

    // Already held 45ms on pointerdown -> immediate press
    scheduler.clickAt(0.2, 0.3, 0, { alreadySettledMs: 45 })
    expect(events).toEqual(['move:0.20,0.30', 'move:0.20,0.30', 'btn:0:down'])

    // Rapid second tap with right button before the first finishes -> releases left button first
    vi.advanceTimersByTime(15)
    scheduler.clickAt(0.8, 0.6, 1, { alreadySettledMs: 40 })
    expect(events).toEqual([
      'move:0.20,0.30',
      'move:0.20,0.30',
      'btn:0:down',
      'btn:0:up',
      'move:0.80,0.60',
      'move:0.80,0.60',
      'btn:1:down',
    ])

    // Explicit cancel releases the active button immediately (e.g. unmount)
    scheduler.cancel()
    expect(events.at(-1)).toBe('btn:1:up')

    // No stray timer callbacks after cancel
    vi.advanceTimersByTime(200)
    expect(events).toHaveLength(8)
  })
})
