export interface DosCanvasRect {
  left: number
  top: number
  width: number
  height: number
}

export interface DosMouseNormalizedPoint {
  x: number
  y: number
}

/**
 * Minimum time (ms) between moving the DOS cursor and pressing a mouse button
 * so 60/70 Hz INT 33h games (such as Lands of Lore) always process the new
 * coordinates before registering the click.
 */
export const DOS_DIRECT_MOTION_SETTLE_MS = 30

/**
 * Minimum button hold duration (ms) so fast mobile taps are never missed
 * between DOSBox input polling frames.
 */
export const DOS_DIRECT_CLICK_HOLD_MS = 50

/** Generous finger-roll tolerance so normal taps always register as clicks. */
export const DOS_DIRECT_TAP_MAX_MOVE_PX = 22
export const DOS_DIRECT_TAP_MAX_DURATION_MS = 450

const EDGE_SNAP_EPSILON = 0.01

/**
 * Maps viewport client coordinates directly onto the rendered js-dos WebGL
 * canvas rectangle (which always fills 100% of its `<canvas>` quad regardless
 * of `renderAspect`), avoiding js-dos's buggy virtual letterbox offset on `Fit`.
 */
export const projectClientPointToCanvas = (
  clientX: number,
  clientY: number,
  rect: DosCanvasRect | null | undefined,
): DosMouseNormalizedPoint | null => {
  if (!rect || rect.width <= 0 || rect.height <= 0) return null

  let x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  let y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))

  if (x <= EDGE_SNAP_EPSILON) x = 0
  else if (x >= 1 - EDGE_SNAP_EPSILON) x = 1

  if (y <= EDGE_SNAP_EPSILON) y = 0
  else if (y >= 1 - EDGE_SNAP_EPSILON) y = 1

  return { x, y }
}

export interface DosMouseDispatch {
  move: (x: number, y: number) => void
  button: (button: 0 | 1, pressed: boolean) => void
}

export interface DosDirectClickScheduler {
  clickAt: (x: number, y: number, button: 0 | 1, options?: { alreadySettledMs?: number }) => void
  cancel: () => void
}

/**
 * Schedules clean `motion -> settle -> press -> hold -> release` DOS mouse clicks
 * and guarantees no mouse button stays stuck if rapid consecutive taps occur or
 * the player unmounts mid-click.
 */
export const createDosDirectClickScheduler = (
  dispatch: DosMouseDispatch,
): DosDirectClickScheduler => {
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let releaseTimer: ReturnType<typeof setTimeout> | null = null
  let pressedButton: (0 | 1) | null = null

  const cancel = () => {
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      settleTimer = null
    }
    if (releaseTimer !== null) {
      clearTimeout(releaseTimer)
      releaseTimer = null
    }
    if (pressedButton !== null) {
      const btn = pressedButton
      pressedButton = null
      dispatch.button(btn, false)
    }
  }

  const clickAt = (
    x: number,
    y: number,
    button: 0 | 1,
    options: { alreadySettledMs?: number } = {},
  ) => {
    cancel()
    dispatch.move(x, y)

    const settled = Math.max(0, options.alreadySettledMs ?? 0)
    const waitMs = Math.max(0, DOS_DIRECT_MOTION_SETTLE_MS - settled)

    const pressAndRelease = () => {
      dispatch.move(x, y)
      pressedButton = button
      dispatch.button(button, true)
      releaseTimer = setTimeout(() => {
        releaseTimer = null
        if (pressedButton === button) {
          pressedButton = null
          dispatch.button(button, false)
        }
      }, DOS_DIRECT_CLICK_HOLD_MS)
    }

    if (waitMs === 0) {
      pressAndRelease()
    } else {
      settleTimer = setTimeout(() => {
        settleTimer = null
        pressAndRelease()
      }, waitMs)
    }
  }

  return {
    clickAt,
    cancel,
  }
}
