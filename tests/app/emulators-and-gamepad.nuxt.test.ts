import 'fake-indexeddb/auto'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useConsoleEmulator } from '../../app/composables/useConsoleEmulator'
import { useDosEmulator } from '../../app/composables/useDosEmulator'
import { useGamepad } from '../../app/composables/useGamepad'
import type { LibraryGame } from '../../app/types/emulator'
import { GAMES_LAB_DB_NAME } from '../../app/utils/rom-storage'

const mockLaunch = vi.fn()

vi.mock('nostalgist', () => ({
  Nostalgist: {
    launch: (...args: unknown[]) => mockLaunch(...args),
  },
}))

const sampleConsoleGame: LibraryGame = {
  id: 'a'.repeat(64),
  gameHash: 'a'.repeat(64),
  title: 'Super Metroid',
  fileName: 'Super Metroid.sfc',
  systemId: 'snes',
  sizeBytes: 4,
  addedAt: '2026-12-18T00:00:00.000Z',
  lastPlayedAt: null,
  favorite: false,
  storageBackend: 'idb',
  playTimeSeconds: 0,
}

const sampleDosGame: LibraryGame = {
  ...sampleConsoleGame,
  id: 'b'.repeat(64),
  gameHash: 'b'.repeat(64),
  title: 'Lands of Lore',
  fileName: 'lands-of-lore.jsdos',
  systemId: 'dos',
}

describe('useConsoleEmulator', () => {
  afterEach(() => {
    mockLaunch.mockReset()
    vi.restoreAllMocks()
  })

  it('launches a Libretro core, handles controls, SRAM, save states, and teardown', async () => {
    const fakeInstance = {
      pause: vi.fn(),
      resume: vi.fn(),
      restart: vi.fn(),
      sendCommand: vi.fn(),
      pressDown: vi.fn(),
      pressUp: vi.fn(),
      saveSRAM: vi.fn().mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])])),
      saveState: vi.fn().mockResolvedValue({
        state: new Blob([new Uint8Array([9, 8, 7])]),
        thumbnail: undefined,
      }),
      loadState: vi.fn().mockResolvedValue(undefined),
      resize: vi.fn(),
      exit: vi.fn(),
    }
    mockLaunch.mockResolvedValue(fakeInstance)

    let api!: ReturnType<typeof useConsoleEmulator>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useConsoleEmulator()
          return () => null
        },
      }),
    )

    const canvas = document.createElement('canvas')
    const started = await api.start(
      canvas,
      sampleConsoleGame,
      new Uint8Array([1, 2, 3, 4]),
      new Uint8Array([5, 6]),
    )

    expect(started).toBe(true)
    expect(api.isReady.value).toBe(true)
    expect(mockLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        element: canvas,
        core: 'snes9x',
      }),
    )

    api.togglePause()
    expect(api.isPaused.value).toBe(true)
    expect(fakeInstance.pause).toHaveBeenCalledTimes(1)

    api.togglePause()
    expect(api.isPaused.value).toBe(false)
    expect(fakeInstance.resume).toHaveBeenCalledTimes(1)

    api.toggleMute()
    expect(api.isMuted.value).toBe(true)
    api.toggleFastForward()
    expect(api.isFastForward.value).toBe(true)
    expect(fakeInstance.sendCommand).toHaveBeenCalledWith('MUTE')
    expect(fakeInstance.sendCommand).toHaveBeenCalledWith('FAST_FORWARD')

    api.pressButton('a', true)
    api.pressButton('a', false)
    expect(fakeInstance.pressDown).toHaveBeenCalledWith('a')
    expect(fakeInstance.pressUp).toHaveBeenCalledWith('a')

    const sram = await api.captureSram()
    expect(sram).toEqual(new Uint8Array([1, 2, 3]))

    const captured = await api.captureState()
    expect(captured?.data).toEqual(new Uint8Array([9, 8, 7]))

    const restored = await api.restoreState(new Uint8Array([9, 8, 7]))
    expect(restored).toBe(true)
    expect(fakeInstance.loadState).toHaveBeenCalledTimes(1)

    api.restart()
    expect(fakeInstance.restart).toHaveBeenCalledTimes(1)

    await api.stop()
    expect(api.isReady.value).toBe(false)
    expect(fakeInstance.exit).toHaveBeenCalledWith({ removeCanvas: false })

    wrapper.unmount()
  })

  it('rejects non-libretro systems cleanly', async () => {
    let api!: ReturnType<typeof useConsoleEmulator>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useConsoleEmulator()
          return () => null
        },
      }),
    )

    const started = await api.start(
      document.createElement('canvas'),
      sampleDosGame,
      new Uint8Array([1]),
    )
    expect(started).toBe(false)
    expect(api.errorMessage.value).toContain('MS-DOS')
    wrapper.unmount()
  })
})

describe('useDosEmulator', () => {
  afterEach(() => {
    delete window.Dos
    indexedDB.deleteDatabase(GAMES_LAB_DB_NAME)
    vi.restoreAllMocks()
  })

  it('mounts BYOR .jsdos bytes, triggers save callback on push, and revokes blob URL on stop', async () => {
    const onSavePersisted = vi.fn()
    const stopSpy = vi.fn().mockResolvedValue(undefined)
    let capturedPush: ((key: string, bundle: Uint8Array) => Promise<void>) | undefined

    const script = document.createElement('script')
    script.src = 'https://v8.js-dos.com/latest/js-dos.js'
    document.head.appendChild(script)

    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-dos-bundle')

    window.Dos = vi.fn((_el, options) => {
      capturedPush = options.fsChanges?.push
      options.onEvent?.('ci-ready', { sendKeyEvent: vi.fn() })
      return {
        save: async () => {
          await capturedPush?.('key', new Uint8Array([7, 7, 7]))
          return true
        },
        stop: stopSpy,
      }
    })

    let api!: ReturnType<typeof useDosEmulator>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useDosEmulator({ onSavePersisted })
          return () => null
        },
      }),
    )

    const container = document.createElement('div')
    const ok = await api.start(container, sampleDosGame, new Uint8Array([1, 2, 3]))
    expect(ok).toBe(true)
    expect(api.isReady.value).toBe(true)

    const saved = await api.saveNow()
    expect(saved).toEqual(new Uint8Array([7, 7, 7]))
    expect(onSavePersisted).toHaveBeenCalledWith(new Uint8Array([7, 7, 7]))

    await api.stop(false)
    expect(stopSpy).toHaveBeenCalledTimes(1)
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-dos-bundle')

    script.remove()
    wrapper.unmount()
  })
})

describe('useGamepad', () => {
  it('hides touch overlay automatically when a physical gamepad connects', async () => {
    let pads: Array<Gamepad | null> = []
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => pads,
      configurable: true,
    })
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 5,
      configurable: true,
    })

    let api!: ReturnType<typeof useGamepad>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useGamepad()
          return () => null
        },
      }),
    )

    expect(api.isTouchDevice.value).toBe(true)
    expect(api.hasPhysicalGamepad.value).toBe(false)
    expect(api.showTouchOverlay.value).toBe(true)

    pads = [{ id: '8BitDo SN30 Pro', connected: true } as Gamepad]
    window.dispatchEvent(new Event('gamepadconnected'))

    expect(api.hasPhysicalGamepad.value).toBe(true)
    expect(api.connectedNames.value).toEqual(['8BitDo SN30 Pro'])
    expect(api.showTouchOverlay.value).toBe(false)

    // Manual override stays respected
    api.showTouchOverlay.value = true
    expect(api.showTouchOverlay.value).toBe(true)

    wrapper.unmount()
  })
})
