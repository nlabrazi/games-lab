import 'fake-indexeddb/auto'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useCloudAuth } from '../../app/composables/useCloudAuth'
import { useConsoleEmulator } from '../../app/composables/useConsoleEmulator'
import { useDosEmulator } from '../../app/composables/useDosEmulator'
import { useGamepad } from '../../app/composables/useGamepad'
import type { LibraryGame } from '../../app/types/emulator'
import { clearServerBiosMemoryCache } from '../../app/utils/bios-storage'
import { GAMES_LAB_DB_NAME } from '../../app/utils/rom-storage'

const mockLaunch = vi.fn()
const mockLoadEmulatorJsCore = vi.fn()

vi.mock('nostalgist', () => ({
  Nostalgist: {
    launch: (...args: unknown[]) => mockLaunch(...args),
  },
}))

vi.mock('../../app/utils/emulatorjs-core', () => ({
  loadEmulatorJsCore: (...args: unknown[]) => mockLoadEmulatorJsCore(...args),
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
    clearServerBiosMemoryCache()
    mockLaunch.mockReset()
    mockLoadEmulatorJsCore.mockReset()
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

  it('launches Amiga via EmulatorJS PUAE core loader and uses EmulatorJS hooks for controls and states', async () => {
    const fakeJsBlob = new Blob(['export async function getEmscripten() {}'], {
      type: 'application/javascript',
    })
    const fakeWasmBlob = new Blob([new Uint8Array([0, 97, 115, 109])], {
      type: 'application/wasm',
    })
    mockLoadEmulatorJsCore.mockResolvedValue({ jsBlob: fakeJsBlob, wasmBlob: fakeWasmBlob })

    const heap = new Uint8Array([0, 0, 11, 22, 33, 44])
    const fsWrites: Record<string, Uint8Array> = {}
    const loadStateFn = vi.fn().mockReturnValue(0)
    const ejsMod = {
      HEAPU8: heap,
      FS: {
        writeFile: vi.fn((path: string, data: Uint8Array) => {
          fsWrites[path] = data
        }),
        unlink: vi.fn(),
      },
      cwrap: vi.fn((name: string) => {
        if (name === 'save_state_info') return () => '4|2|1'
        if (name === 'load_state') return loadStateFn
        return vi.fn()
      }),
      _toggleMainLoop: vi.fn(),
      _system_restart: vi.fn(),
      _toggle_fastforward: vi.fn(),
      _simulate_input: vi.fn(),
      _save_state_info: vi.fn(),
      _load_state: vi.fn(),
    }

    mockLaunch.mockResolvedValue({
      exit: vi.fn(),
      getEmscriptenModule: () => ejsMod,
    })

    let api!: ReturnType<typeof useConsoleEmulator>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useConsoleEmulator()
          return () => null
        },
      }),
    )

    const amigaGame: LibraryGame = {
      ...sampleConsoleGame,
      id: 'c'.repeat(64),
      gameHash: 'c'.repeat(64),
      title: 'Turrican',
      fileName: 'Turrican.adf',
      systemId: 'amiga',
    }

    const started = await api.start(
      document.createElement('canvas'),
      amigaGame,
      new Uint8Array([0x44, 0x4f, 0x53, 0x00]),
    )
    expect(started).toBe(true)
    expect(mockLoadEmulatorJsCore).toHaveBeenCalledWith('puae', expect.any(Object))

    const launchArgs = mockLaunch.mock.calls[0]?.[0] as {
      core: string
      retroarchCoreConfig?: Record<string, string>
      resolveCoreJs?: () => Promise<Blob>
      resolveCoreWasm?: () => Promise<Blob>
    }
    expect(launchArgs.core).toBe('puae')
    expect(launchArgs.retroarchCoreConfig?.puae_model).toBe('auto')
    expect(await launchArgs.resolveCoreJs?.()).toBe(fakeJsBlob)
    expect(await launchArgs.resolveCoreWasm?.()).toBe(fakeWasmBlob)

    api.togglePause()
    expect(ejsMod._toggleMainLoop).toHaveBeenCalledWith(0)
    api.togglePause()
    expect(ejsMod._toggleMainLoop).toHaveBeenCalledWith(1)

    api.toggleFastForward()
    expect(ejsMod._toggle_fastforward).toHaveBeenCalledWith(1)

    api.pressButton('select', true)
    expect(ejsMod._simulate_input).toHaveBeenCalledWith(0, 2, 1)

    const state = await api.captureState()
    expect(state?.data).toEqual(new Uint8Array([11, 22, 33, 44]))

    const restored = await api.restoreState(new Uint8Array([55, 66]))
    expect(restored).toBe(true)
    expect(fsWrites['/gameslab-restore.state']).toEqual(new Uint8Array([55, 66]))
    expect(loadStateFn).toHaveBeenCalledWith('/gameslab-restore.state', 0)

    api.restart()
    expect(ejsMod._system_restart).toHaveBeenCalledTimes(1)

    await api.stop()
    wrapper.unmount()
  })

  it('automatically injects private server BIOS into Nostalgist when cloud session is authenticated', async () => {
    const fakeJsBlob = new Blob(['export async function getEmscripten() {}'], {
      type: 'application/javascript',
    })
    const fakeWasmBlob = new Blob([new Uint8Array([0, 97, 115, 109])], {
      type: 'application/wasm',
    })
    mockLoadEmulatorJsCore.mockResolvedValue({ jsBlob: fakeJsBlob, wasmBlob: fakeWasmBlob })
    mockLaunch.mockResolvedValue({ exit: vi.fn() })

    const kickBytes = new Uint8Array([0x11, 0x14, 0x4e, 0xf9])
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/bios/amiga') {
        return new Response(
          JSON.stringify({
            systemId: 'amiga',
            files: [
              {
                fileName: 'kick34005.A500',
                label: 'Kickstart 1.3 (Amiga 500)',
                sizeBytes: kickBytes.byteLength,
                md5: '82a21c1890cae844b3df741f2762d48d',
                transformed: 'dedoubled-256k',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (url === '/api/bios/amiga/kick34005.A500') {
        return new Response(kickBytes, { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    })

    let api!: ReturnType<typeof useConsoleEmulator>
    let auth!: ReturnType<typeof useCloudAuth>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          auth = useCloudAuth()
          auth.authenticated.value = true
          api = useConsoleEmulator()
          return () => null
        },
      }),
    )

    const amigaGame: LibraryGame = {
      ...sampleConsoleGame,
      id: 'd'.repeat(64),
      gameHash: 'd'.repeat(64),
      title: 'Shadow of the Beast',
      fileName: 'Beast.adf',
      systemId: 'amiga',
    }

    const started = await api.start(
      document.createElement('canvas'),
      amigaGame,
      new Uint8Array([0x44, 0x4f, 0x53, 0x00]),
    )
    expect(started).toBe(true)

    const launchArgs = mockLaunch.mock.calls[0]?.[0] as {
      bios?: Array<{ fileName: string; fileContent: Blob }>
    }
    expect(launchArgs.bios?.map((b) => b.fileName)).toEqual(['kick34005.A500'])

    auth.authenticated.value = false
    await api.stop()
    wrapper.unmount()
  })

  it('unpacks zipped PS1 CUE+BIN bundles into multi-file Nostalgist rom payload', async () => {
    mockLaunch.mockResolvedValue({ exit: vi.fn() })

    let api!: ReturnType<typeof useConsoleEmulator>
    const wrapper = await mountSuspended(
      defineComponent({
        setup() {
          api = useConsoleEmulator()
          return () => null
        },
      }),
    )

    const ps1CueZip = zipSync({
      'Rayman.cue': strToU8('FILE "Rayman.bin" BINARY\n'),
      'Rayman.bin': new Uint8Array([1, 2, 3, 4]),
    })
    const ps1Game: LibraryGame = {
      ...sampleConsoleGame,
      id: 'e'.repeat(64),
      gameHash: 'e'.repeat(64),
      title: 'Rayman',
      fileName: 'Rayman.zip',
      systemId: 'ps1',
    }

    const started = await api.start(document.createElement('canvas'), ps1Game, ps1CueZip)
    expect(started).toBe(true)
    const launchArgs = mockLaunch.mock.calls[0]?.[0] as {
      core: string
      rom: Array<{ fileName: string; fileContent: Blob }>
    }
    expect(launchArgs.core).toBe('pcsx_rearmed')
    expect(Array.isArray(launchArgs.rom)).toBe(true)
    expect(launchArgs.rom.map((r) => r.fileName)).toEqual(['Rayman.cue', 'Rayman.bin'])

    await api.stop()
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

  it('mounts BYOR .jsdos bytes, ignores directory-only saves, deduplicates real saves via ci.persist, and revokes blob URL on stop', async () => {
    const onSavePersisted = vi.fn()
    const stopSpy = vi.fn().mockResolvedValue(undefined)
    const emptyDirZip = zipSync({ 'LandsOL/': new Uint8Array(0) })
    const realSaveZip = zipSync({ 'LandsOL/_SAVE000.DAT': strToU8('SAVE-1') })
    const persistMock = vi
      .fn<() => Promise<Uint8Array>>()
      .mockResolvedValueOnce(emptyDirZip)
      .mockResolvedValueOnce(realSaveZip)
      .mockResolvedValueOnce(realSaveZip)
      .mockResolvedValueOnce(realSaveZip)

    const script = document.createElement('script')
    script.src = 'https://v8.js-dos.com/latest/js-dos.js'
    document.head.appendChild(script)

    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-dos-bundle')

    const setKioskSpy = vi.fn()
    const setThinSidebarSpy = vi.fn()

    window.Dos = vi.fn((_el, options) => {
      options.onEvent?.('ci-ready', { sendKeyEvent: vi.fn(), persist: persistMock })
      return {
        save: vi.fn().mockResolvedValue(true),
        setKiosk: setKioskSpy,
        setThinSidebar: setThinSidebarSpy,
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

    // Desktop defaults: hide OS cursor, use native AsIs aspect (zero mouse offset), expose thin sidebar
    expect(window.Dos).toHaveBeenCalledWith(
      container,
      expect.objectContaining({
        kiosk: false,
        thinSidebar: true,
        noCursor: true,
        renderAspect: 'AsIs',
      }),
    )

    // Expanding js-dos sidebar turns off kiosk & thinSidebar
    expect(api.toggleNativeSidebar(false)).toBe(true)
    expect(setKioskSpy).toHaveBeenLastCalledWith(false)
    expect(setThinSidebarSpy).toHaveBeenLastCalledWith(false)

    // Collapsing while a js-dos frame is open clicks the highlighted frame button first so it never stays stuck
    const sidebar = document.createElement('div')
    sidebar.className = 'sidebar'
    const contentbar = document.createElement('div')
    contentbar.className = 'contentbar'
    const activeSettingsBtn = document.createElement('div')
    activeSettingsBtn.className = 'sidebar-button sidebar-highlight'
    const closeFrameClick = vi.fn()
    activeSettingsBtn.addEventListener('click', closeFrameClick)
    sidebar.append(contentbar, activeSettingsBtn)
    const openFrame = document.createElement('div')
    openFrame.className = 'frame'
    container.append(sidebar, openFrame)

    expect(api.toggleNativeSidebar(false)).toBe(false)
    expect(closeFrameClick).toHaveBeenCalledTimes(1)
    expect(setThinSidebarSpy).toHaveBeenLastCalledWith(true)

    // Mobile mode uses kiosk + Fit so custom linear touch projection fills the screen without sidebar clutter
    await api.start(container, sampleDosGame, new Uint8Array([1, 2, 3]), { isTouchDevice: true })
    expect(window.Dos).toHaveBeenLastCalledWith(
      container,
      expect.objectContaining({
        kiosk: true,
        thinSidebar: false,
        noCursor: false,
        renderAspect: 'Fit',
      }),
    )

    // Collapsing on mobile returns to kiosk mode
    expect(api.toggleNativeSidebar(true)).toBe(false)
    expect(setKioskSpy).toHaveBeenLastCalledWith(true)

    // Reset mock counts after second start for save persistence assertions
    persistMock.mockReset()
    persistMock
      .mockResolvedValueOnce(emptyDirZip)
      .mockResolvedValueOnce(realSaveZip)
      .mockResolvedValueOnce(realSaveZip)
      .mockResolvedValueOnce(realSaveZip)
    stopSpy.mockClear()

    // 1. Directory-only changes archive is skipped (no false save / cloud push)
    expect(await api.saveNow()).toBeNull()
    expect(onSavePersisted).not.toHaveBeenCalled()

    // 2. Real in-game save file is persisted and triggers callback
    const saved = await api.saveNow()
    expect(saved).toEqual(realSaveZip)
    expect(onSavePersisted).toHaveBeenCalledTimes(1)
    expect(onSavePersisted).toHaveBeenCalledWith(realSaveZip)

    // 3. Unchanged content on next autosave tick is deduplicated
    expect(await api.saveNow()).toBeNull()
    expect(onSavePersisted).toHaveBeenCalledTimes(1)

    // 4. Manual force save with notify: false persists without firing duplicate callback
    expect(await api.saveNow({ force: true, notify: false })).toEqual(realSaveZip)
    expect(onSavePersisted).toHaveBeenCalledTimes(1)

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
