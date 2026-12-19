import type { Nostalgist } from 'nostalgist'
import { ref } from 'vue'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame } from '~/types/emulator'
import { readBiosBinariesForSystem } from '~/utils/bios-storage'

export interface CapturedSaveState {
  data: Uint8Array
  thumbnailDataUrl?: string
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
  const isLoading = ref(false)
  const isReady = ref(false)
  const isPaused = ref(false)
  const isMuted = ref(false)
  const isFastForward = ref(false)
  const statusMessage = ref('')
  const errorMessage = ref('')

  let instance: Nostalgist | null = null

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

      const romCopy = new Uint8Array(romBytes.byteLength)
      romCopy.set(romBytes)
      const romBlob = new Blob([romCopy], { type: 'application/octet-stream' })

      const sramBlob =
        initialSram && initialSram.byteLength > 0
          ? (() => {
              const copy = new Uint8Array(initialSram.byteLength)
              copy.set(initialSram)
              return new Blob([copy], { type: 'application/octet-stream' })
            })()
          : undefined

      const sramBaseName = game.fileName.replace(/\.[^.]+$/, '')

      const localBiosFiles = system.biosSpec
        ? await readBiosBinariesForSystem(game.systemId).catch(() => [])
        : []
      const biosPayload =
        localBiosFiles.length > 0
          ? localBiosFiles.map(({ fileName, data }) => {
              const copy = new Uint8Array(data.byteLength)
              copy.set(data)
              return {
                fileName,
                fileContent: new Blob([copy], { type: 'application/octet-stream' }),
              }
            })
          : undefined

      instance = await NostalgistClass.launch({
        element: canvas,
        core: system.coreName,
        rom: {
          fileName: game.fileName,
          fileContent: romBlob,
        },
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
        },
        ...(coresBaseUrl
          ? {
              resolveCoreJs: (core: string) => `${coresBaseUrl}/${core}_libretro.js`,
              resolveCoreWasm: (core: string) => `${coresBaseUrl}/${core}_libretro.wasm`,
            }
          : {}),
      })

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
    instance.pause()
    isPaused.value = true
  }

  const resume = () => {
    if (!instance || !isReady.value || !isPaused.value) return
    instance.resume()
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
    instance.restart()
    isPaused.value = false
  }

  const toggleMute = () => {
    if (!instance || !isReady.value) return
    instance.sendCommand('MUTE')
    isMuted.value = !isMuted.value
  }

  const toggleFastForward = () => {
    if (!instance || !isReady.value) return
    instance.sendCommand('FAST_FORWARD')
    isFastForward.value = !isFastForward.value
  }

  const pressButton = (button: string, pressed: boolean) => {
    if (!instance || !isReady.value) return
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
