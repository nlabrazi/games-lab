import { unzipSync } from 'fflate'
import type { Nostalgist } from 'nostalgist'
import { ref } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame } from '~/types/emulator'
import { loadMergedBiosBinariesForSystem } from '~/utils/bios-storage'
import { extractCueBundleEntries, inspectZipArchive } from '~/utils/dos-zip'
import { loadEmulatorJsCore } from '~/utils/emulatorjs-core'
import { convertIpfEntriesInZip, convertIpfToPlayableDisk, isIpfBytes } from '~/utils/ipf-decoder'

export interface CapturedSaveState {
  data: Uint8Array
  thumbnailDataUrl?: string
}

interface EmulatorJsModuleExtras {
  FS?: {
    writeFile: (path: string, data: Uint8Array) => void
    unlink: (path: string) => void
  }
  HEAPU8?: Uint8Array
  cwrap?: <T extends (...args: never[]) => unknown>(
    ident: string,
    returnType: string | null,
    argTypes: string[],
  ) => T
  _toggleMainLoop?: (running: number) => void
  _system_restart?: () => void
  _toggle_fastforward?: (enabled: number) => void
  _simulate_input?: (player: number, index: number, value: number) => void
  _save_state_info?: () => number
  _load_state?: () => number
}

const RETROPAD_BUTTON_INDEX: Record<string, number> = {
  b: 0,
  y: 1,
  select: 2,
  start: 3,
  up: 4,
  down: 5,
  left: 6,
  right: 7,
  a: 8,
  x: 9,
  l: 10,
  r: 11,
  l2: 12,
  r2: 13,
  l3: 14,
  r3: 15,
}

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

const toUint8Array = async (blob: Blob): Promise<Uint8Array> =>
  new Uint8Array(await blob.arrayBuffer())

export const useConsoleEmulator = () => {
  const config = useRuntimeConfig()
  const { authenticated: cloudAuthenticated } = useCloudAuth()
  const isLoading = ref(false)
  const isReady = ref(false)
  const isPaused = ref(false)
  const isMuted = ref(false)
  const isFastForward = ref(false)
  const statusMessage = ref('')
  const errorMessage = ref('')

  let instance: Nostalgist | null = null
  let activeCanvas: HTMLCanvasElement | null = null

  const getEjsModule = (): EmulatorJsModuleExtras | null => {
    if (!instance || typeof instance.getEmscriptenModule !== 'function') return null
    try {
      return (instance.getEmscriptenModule() as EmulatorJsModuleExtras | undefined) ?? null
    } catch {
      return null
    }
  }

  const start = async (
    canvas: HTMLCanvasElement,
    game: LibraryGame,
    romBytes: Uint8Array,
    initialSram?: Uint8Array | null,
  ): Promise<boolean> => {
    const system = getSystemDefinition(game.systemId)
    if (system.engine !== 'libretro' || !system.coreName) {
      errorMessage.value = `Le système ${system.name} n'est pas géré par le moteur console.`
      return false
    }

    await stop()
    isLoading.value = true
    isReady.value = false
    isPaused.value = false
    isMuted.value = false
    isFastForward.value = false
    errorMessage.value = ''
    statusMessage.value = `Chargement du cœur ${system.shortName} (${system.coreName})...`

    try {
      const { Nostalgist: NostalgistClass } = await import('nostalgist')
      const coresBaseUrl = String(config.public.libretroCoresBaseUrl || '').replace(/\/$/, '')

      let romPayload:
        | { fileName: string; fileContent: Blob }
        | Array<{ fileName: string; fileContent: Blob }>
      let sramBaseName = game.fileName.replace(/\.[^.]+$/, '')

      const lowerFileName = game.fileName.trim().toLowerCase()
      if (game.systemId === 'amiga' && (lowerFileName.endsWith('.ipf') || isIpfBytes(romBytes))) {
        statusMessage.value = `Décodage de l'image Amiga IPF (${game.title})…`
        const converted = convertIpfToPlayableDisk(romBytes, game.fileName)
        const copy = new Uint8Array(converted.data.byteLength)
        copy.set(converted.data)
        sramBaseName = converted.fileName.replace(/\.[^.]+$/, '')
        romPayload = {
          fileName: converted.fileName,
          fileContent: new Blob([copy], { type: 'application/octet-stream' }),
        }
      } else if (lowerFileName.endsWith('.zip') && game.systemId !== 'arcade') {
        const zipInfo = (() => {
          try {
            return inspectZipArchive(romBytes, game.fileName)
          } catch {
            return { kind: 'unknown' as const }
          }
        })()

        if (zipInfo.kind === 'cue-bundle') {
          statusMessage.value = `Extraction des pistes CD (${zipInfo.cueFileName})…`
          const cueEntries = extractCueBundleEntries(romBytes)
          if (cueEntries.length > 0) {
            sramBaseName = (cueEntries[0]?.fileName ?? zipInfo.cueFileName).replace(/\.[^.]+$/, '')
            romPayload = cueEntries.map(({ fileName, data }) => {
              const copy = new Uint8Array(data.byteLength)
              copy.set(data)
              return {
                fileName,
                fileContent: new Blob([copy], { type: 'application/octet-stream' }),
              }
            })
          } else {
            const romCopy = new Uint8Array(romBytes.byteLength)
            romCopy.set(romBytes)
            romPayload = {
              fileName: game.fileName,
              fileContent: new Blob([romCopy], { type: 'application/octet-stream' }),
            }
          }
        } else if (game.systemId === 'amiga' && zipInfo.kind === 'amiga-zip') {
          const unzipped = unzipSync(romBytes)
          const hasIpfEntries = Object.keys(unzipped).some((k) => k.toLowerCase().endsWith('.ipf'))
          if (hasIpfEntries) {
            statusMessage.value = `Décodage des disquettes Amiga IPF (${game.title})…`
            const { bytes: convertedZip } = convertIpfEntriesInZip(unzipped)
            const copy = new Uint8Array(convertedZip.byteLength)
            copy.set(convertedZip)
            romPayload = {
              fileName: game.fileName,
              fileContent: new Blob([copy], { type: 'application/zip' }),
            }
          } else {
            const romCopy = new Uint8Array(romBytes.byteLength)
            romCopy.set(romBytes)
            romPayload = {
              fileName: game.fileName,
              fileContent: new Blob([romCopy], { type: 'application/octet-stream' }),
            }
          }
        } else {
          const romCopy = new Uint8Array(romBytes.byteLength)
          romCopy.set(romBytes)
          romPayload = {
            fileName: game.fileName,
            fileContent: new Blob([romCopy], { type: 'application/octet-stream' }),
          }
        }
      } else {
        const romCopy = new Uint8Array(romBytes.byteLength)
        romCopy.set(romBytes)
        romPayload = {
          fileName: game.fileName,
          fileContent: new Blob([romCopy], { type: 'application/octet-stream' }),
        }
      }

      const sramBlob =
        initialSram && initialSram.byteLength > 0
          ? (() => {
              const copy = new Uint8Array(initialSram.byteLength)
              copy.set(initialSram)
              return new Blob([copy], { type: 'application/octet-stream' })
            })()
          : undefined

      const shouldCheckBios = Boolean(system.biosSpec || cloudAuthenticated.value)
      const biosLoad = shouldCheckBios
        ? await loadMergedBiosBinariesForSystem(game.systemId, {
            includeServerBios: cloudAuthenticated.value,
          }).catch(() => ({ files: [], localCount: 0, serverCount: 0 }))
        : { files: [], localCount: 0, serverCount: 0 }
      const biosPayload =
        biosLoad.files.length > 0
          ? biosLoad.files.map(({ fileName, data }) => {
              const copy = new Uint8Array(data.byteLength)
              copy.set(data)
              return {
                fileName,
                fileContent: new Blob([copy], { type: 'application/octet-stream' }),
              }
            })
          : undefined

      let customCoreResolvers:
        | {
            resolveCoreJs: (core: string) => Promise<Blob> | string
            resolveCoreWasm: (core: string) => Promise<Blob> | string
          }
        | undefined

      if (coresBaseUrl) {
        customCoreResolvers = {
          resolveCoreJs: (core: string) => `${coresBaseUrl}/${core}_libretro.js`,
          resolveCoreWasm: (core: string) => `${coresBaseUrl}/${core}_libretro.wasm`,
        }
      } else if (system.coreSource === 'emulatorjs') {
        const coreAssets = await loadEmulatorJsCore(system.coreName, {
          onStatus: (message) => {
            statusMessage.value = message
          },
        })
        statusMessage.value = `Démarrage de ${system.name} (${system.coreName})...`
        customCoreResolvers = {
          resolveCoreJs: async () => coreAssets.jsBlob,
          resolveCoreWasm: async () => coreAssets.wasmBlob,
        }
      }

      instance = await NostalgistClass.launch({
        element: canvas,
        core: system.coreName,
        rom: romPayload,
        ...(biosPayload ? { bios: biosPayload } : {}),
        sram: sramBlob
          ? {
              fileName: `${sramBaseName}.${system.sramType ?? 'srm'}`,
              fileContent: sramBlob,
            }
          : undefined,
        sramType: system.sramType ?? 'srm',
        size: 'auto',
        retroarchConfig: {
          savestate_thumbnail_enable: true,
          video_smooth: false,
          fastforward_ratio: 2.5,
          ...(system.coreSource === 'emulatorjs'
            ? {
                system_directory: '/home/web_user/retroarch/userdata/system',
                savefile_directory: '/home/web_user/retroarch/userdata/saves',
                savestate_directory: '/home/web_user/retroarch/userdata/states',
                sort_savefiles_enable: true,
                sort_savestates_enable: true,
              }
            : {}),
        },
        ...(system.coreOptions ? { retroarchCoreConfig: system.coreOptions } : {}),
        ...(customCoreResolvers ?? {}),
      })

      activeCanvas = canvas
      isReady.value = true
      statusMessage.value = ''
      return true
    } catch (error) {
      errorMessage.value =
        error instanceof Error ? error.message : "Impossible de démarrer l'émulateur console."
      statusMessage.value = ''
      return false
    } finally {
      isLoading.value = false
    }
  }

  const stop = async () => {
    if (!instance) return
    const current = instance
    instance = null
    activeCanvas = null
    isReady.value = false
    isPaused.value = false
    isFastForward.value = false
    try {
      current.exit({ removeCanvas: false })
    } catch {
      // Ignore cleanup errors during teardown
    }
  }

  const pause = () => {
    if (!instance || !isReady.value || isPaused.value) return
    const ejsMod = getEjsModule()
    if (ejsMod && typeof ejsMod._toggleMainLoop === 'function') {
      ejsMod._toggleMainLoop(0)
    } else {
      instance.pause()
    }
    isPaused.value = true
  }

  const resume = () => {
    if (!instance || !isReady.value || !isPaused.value) return
    const ejsMod = getEjsModule()
    if (ejsMod && typeof ejsMod._toggleMainLoop === 'function') {
      ejsMod._toggleMainLoop(1)
    } else {
      instance.resume()
    }
    isPaused.value = false
  }

  const togglePause = () => {
    if (isPaused.value) {
      resume()
    } else {
      pause()
    }
  }

  const restart = () => {
    if (!instance || !isReady.value) return
    const ejsMod = getEjsModule()
    if (ejsMod && typeof ejsMod._system_restart === 'function') {
      ejsMod._system_restart()
      ejsMod._toggleMainLoop?.(1)
    } else {
      instance.restart()
    }
    isPaused.value = false
  }

  const toggleMute = () => {
    if (!instance || !isReady.value) return
    instance.sendCommand('MUTE')
    isMuted.value = !isMuted.value
  }

  const toggleFastForward = () => {
    if (!instance || !isReady.value) return
    const next = !isFastForward.value
    const ejsMod = getEjsModule()
    if (ejsMod && typeof ejsMod._toggle_fastforward === 'function') {
      ejsMod._toggle_fastforward(next ? 1 : 0)
    } else {
      instance.sendCommand('FAST_FORWARD')
    }
    isFastForward.value = next
  }

  const pressButton = (button: string, pressed: boolean) => {
    if (!instance || !isReady.value) return
    const ejsMod = getEjsModule()
    const padIndex = RETROPAD_BUTTON_INDEX[button]
    if (ejsMod && typeof ejsMod._simulate_input === 'function' && padIndex !== undefined) {
      ejsMod._simulate_input(0, padIndex, pressed ? 1 : 0)
      return
    }
    if (pressed) {
      instance.pressDown(button)
    } else {
      instance.pressUp(button)
    }
  }

  const captureSram = async (): Promise<Uint8Array | null> => {
    if (!instance || !isReady.value) return null
    try {
      const blob = await instance.saveSRAM()
      if (!blob || blob.size === 0) return null
      return await toUint8Array(blob)
    } catch {
      return null
    }
  }

  const captureState = async (): Promise<CapturedSaveState | null> => {
    if (!instance || !isReady.value) return null

    const ejsMod = getEjsModule()
    if (
      ejsMod &&
      typeof ejsMod._save_state_info === 'function' &&
      typeof ejsMod.cwrap === 'function' &&
      ejsMod.HEAPU8
    ) {
      const saveStateInfo = ejsMod.cwrap<() => string>('save_state_info', 'string', [])
      const parts = saveStateInfo().split('|')
      if (parts[2] !== '1') {
        throw new Error(parts[0] || "Impossible de capturer l'état de ce cœur.")
      }
      const size = Number.parseInt(parts[0] ?? '0', 10)
      const ptr = Number.parseInt(parts[1] ?? '0', 10)
      if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(ptr)) {
        return null
      }
      const data = new Uint8Array(ejsMod.HEAPU8.subarray(ptr, ptr + size))
      let thumbnailDataUrl: string | undefined
      try {
        const rawThumb = activeCanvas?.toDataURL('image/png')
        if (rawThumb?.startsWith('data:image/png')) {
          thumbnailDataUrl = rawThumb
        }
      } catch {
        // Canvas capture optional
      }
      return { data, thumbnailDataUrl }
    }

    const result = await instance.saveState()
    if (!result?.state || result.state.size === 0) return null

    const data = await toUint8Array(result.state)
    let thumbnailDataUrl: string | undefined
    if (result.thumbnail && result.thumbnail.size > 0) {
      thumbnailDataUrl = await blobToDataUrl(result.thumbnail).catch(() => undefined)
    }
    return { data, thumbnailDataUrl }
  }

  const restoreState = async (data: Uint8Array): Promise<boolean> => {
    if (!instance || !isReady.value || data.byteLength === 0) return false
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)

    const ejsMod = getEjsModule()
    if (
      ejsMod &&
      typeof ejsMod._load_state === 'function' &&
      typeof ejsMod.cwrap === 'function' &&
      ejsMod.FS
    ) {
      const statePath = '/gameslab-restore.state'
      try {
        ejsMod.FS.unlink(statePath)
      } catch {
        // Ignore absent temp file
      }
      ejsMod.FS.writeFile(statePath, copy)
      const loadStateFn = ejsMod.cwrap<(path: string, slot: number) => number>(
        'load_state',
        'number',
        ['string', 'number'],
      )
      loadStateFn(statePath, 0)
      setTimeout(() => {
        try {
          ejsMod.FS?.unlink(statePath)
        } catch {
          // Ignore cleanup errors
        }
      }, 2000)
      return true
    }

    await instance.loadState(new Blob([copy], { type: 'application/octet-stream' }))
    return true
  }

  const resize = (width: number, height: number) => {
    if (!instance || !isReady.value) return
    instance.resize({ width: Math.round(width), height: Math.round(height) })
  }

  return {
    isLoading,
    isReady,
    isPaused,
    isMuted,
    isFastForward,
    statusMessage,
    errorMessage,
    start,
    stop,
    pause,
    resume,
    togglePause,
    restart,
    toggleMute,
    toggleFastForward,
    pressButton,
    captureSram,
    captureState,
    restoreState,
    resize,
  }
}
