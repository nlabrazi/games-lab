import { ref } from 'vue'
import type { LibraryGame } from '~/types/emulator'
import { computeDosSaveContentSignature, prepareDosBundleBytes } from '~/utils/dos-zip'
import { resolveSaveKey } from '~/utils/game-identity'
import { loadLocalSlot, saveLocalSlot } from '~/utils/save-store'

interface DosFsChanges {
  urlToKey?: (bundleUrl: string) => string
  pull?: (key: string) => Promise<Uint8Array | null>
  push?: (key: string, bundle: Uint8Array) => Promise<void>
  delete?: (key: string) => Promise<void>
}

export type DosRenderAspect = 'AsIs' | '1/1' | '5/4' | '4/3' | '16/10' | '16/9' | 'Fit'

interface DosOptions {
  url: string
  pathPrefix?: string
  theme?: 'dark' | 'retro'
  autoStart?: boolean
  kiosk?: boolean
  thinSidebar?: boolean
  noCursor?: boolean
  mouseCapture?: boolean
  imageRendering?: 'pixelated' | 'smooth'
  renderAspect?: DosRenderAspect
  noCloud?: boolean
  noNetworking?: boolean
  fsChanges?: DosFsChanges
  onEvent?: (event: string, arg?: unknown) => void
}

export interface StartDosOptions {
  isTouchDevice?: boolean
}

export interface DosCommandInterface {
  persist?: (onlyChanges?: boolean) => Promise<Uint8Array>
  sendKeyEvent?: (keyCode: number, pressed: boolean) => void
  sendMouseMotion?: (x: number, y: number) => void
  sendMouseButton?: (button: number, pressed: boolean) => void
}

interface DosInstance {
  save?: () => Promise<boolean>
  layers?: { save?: () => Promise<void> }
  setKiosk?: (kiosk: boolean) => void
  setThinSidebar?: (thin: boolean) => void
  setNoCursor?: (noCursor: boolean) => void
  setMouseCapture?: (capture: boolean) => void
  setRenderAspect?: (aspect: DosRenderAspect) => void
  stop?: () => Promise<void>
}

declare global {
  interface Window {
    Dos?: (element: HTMLElement, options: Partial<DosOptions>) => DosInstance
  }
}

let assetsPromise: Promise<void> | null = null

const loadStyleOnce = (href: string) => {
  const normalized = new URL(href, window.location.href).href
  const exists = Array.from(document.styleSheets).some((sheet) => sheet.href === normalized)
  if (exists) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

const loadScriptOnce = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const normalized = new URL(src, window.location.href).href
    if (Array.from(document.scripts).some((script) => script.src === normalized)) {
      resolve()
      return
    }
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`Impossible de charger ${src}`))
    document.head.appendChild(script)
  })

export interface UseDosEmulatorCallbacks {
  onSavePersisted?: (data: Uint8Array) => void | Promise<void>
}

export const useDosEmulator = (callbacks: UseDosEmulatorCallbacks = {}) => {
  const config = useRuntimeConfig()
  const isLoading = ref(false)
  const isReady = ref(false)
  const statusMessage = ref('')
  const errorMessage = ref('')

  let dosInstance: DosInstance | null = null
  let commandInterface: DosCommandInterface | null = null
  let activeContainer: HTMLElement | null = null
  let objectUrl: string | null = null
  let activeGameHash = ''
  let lastPersistedSignature: string | null = null

  const persistBundleIfMeaningful = async (
    bundle: Uint8Array,
    options: { force?: boolean; notify?: boolean } = {},
  ): Promise<Uint8Array | null> => {
    if (!activeGameHash || !bundle || bundle.byteLength === 0) return null
    const signature = await computeDosSaveContentSignature(bundle)
    if (!signature) return null
    if (!options.force && signature === lastPersistedSignature) {
      return null
    }
    lastPersistedSignature = signature
    await saveLocalSlot({
      gameHash: activeGameHash,
      slot: 'dos',
      data: bundle,
    })
    if (options.notify !== false) {
      await callbacks.onSavePersisted?.(bundle)
    }
    return bundle
  }

  const ensureAssets = async () => {
    if (!assetsPromise) {
      const styleUrl = String(config.public.jsDosStyleUrl)
      const scriptUrl = String(config.public.jsDosScriptUrl)
      assetsPromise = Promise.resolve()
        .then(() => loadStyleOnce(styleUrl))
        .then(() => loadScriptOnce(scriptUrl))
    }
    await assetsPromise
  }

  const start = async (
    container: HTMLElement,
    game: LibraryGame,
    romBytes: Uint8Array,
    options: StartDosOptions = {},
  ): Promise<boolean> => {
    await stop(false)
    isLoading.value = true
    isReady.value = false
    errorMessage.value = ''
    statusMessage.value = 'Chargement du lecteur MS-DOS...'
    activeContainer = container
    const targetSaveKey = resolveSaveKey(game)
    activeGameHash = targetSaveKey
    lastPersistedSignature = null

    try {
      await ensureAssets()
      if (!window.Dos) {
        throw new Error("js-dos n'a pas exposé l'API Dos.")
      }

      const preparedBytes = prepareDosBundleBytes(romBytes, game.fileName, {
        selectedExecutable: game.dosExecutable,
        customAutoexec: game.dosAutoexec,
        mountCdrom: game.dosMountCdrom,
        cycles: game.dosCycles,
      })
      const romCopy = new Uint8Array(preparedBytes.byteLength)
      romCopy.set(preparedBytes)
      objectUrl = URL.createObjectURL(new Blob([romCopy], { type: 'application/octet-stream' }))
      statusMessage.value = `Démarrage de ${game.title}...`

      const isTouch = Boolean(options.isTouchDevice)
      const pathPrefix = String(config.public.jsDosPathPrefix || '') || undefined
      // Desktop uses AsIs aspect + noCursor so js-dos's native unlocked mouse mapping stays 1:1
      // without OS cursor overlap, while thinSidebar exposes all native js-dos options on the left.
      // Mobile stays in kiosk + Fit mode because our custom touch overlay projects linearly onto the canvas.
      dosInstance = window.Dos(container, {
        url: objectUrl,
        pathPrefix,
        theme: 'dark',
        autoStart: true,
        kiosk: isTouch,
        thinSidebar: !isTouch,
        noCursor: !isTouch,
        imageRendering: 'pixelated',
        renderAspect: isTouch ? 'Fit' : 'AsIs',
        noCloud: true,
        noNetworking: true,
        fsChanges: {
          urlToKey: () => targetSaveKey,
          pull: async () => {
            const local = await loadLocalSlot(targetSaveKey, 'dos')
            if (!local?.data) return null
            const signature = await computeDosSaveContentSignature(local.data)
            if (!signature) return null
            lastPersistedSignature = signature
            return local.data
          },
          push: async (_key: string, bundle: Uint8Array) => {
            await persistBundleIfMeaningful(bundle)
          },
        },
        onEvent: (event, arg) => {
          if (event === 'ci-ready' && arg && typeof arg === 'object') {
            commandInterface = arg as DosCommandInterface
          }
          if (event === 'bnd-play' || event === 'emu-ready' || event === 'ci-ready') {
            isReady.value = true
            isLoading.value = false
            statusMessage.value = ''
          }
        },
      })

      return true
    } catch (error) {
      errorMessage.value =
        error instanceof Error ? error.message : 'Erreur au chargement du lecteur MS-DOS.'
      statusMessage.value = ''
      isLoading.value = false
      return false
    }
  }

  const saveNow = async (
    options: { force?: boolean; notify?: boolean } = {},
  ): Promise<Uint8Array | null> => {
    if (!dosInstance || !isReady.value || !activeGameHash) return null
    // Call ci.persist(true) directly to avoid js-dos's misleading built-in "Saved in cloud" toast
    // on empty directory-only archives, and only persist when real files changed on C:.
    if (commandInterface?.persist) {
      const changes = await commandInterface.persist(true)
      if (!changes || changes.byteLength === 0) return null
      return persistBundleIfMeaningful(changes, options)
    }
    if (dosInstance.save) {
      await dosInstance.save()
      const saved = await loadLocalSlot(activeGameHash, 'dos')
      return saved?.data ?? null
    }
    if (dosInstance.layers?.save) {
      await dosInstance.layers.save()
      const saved = await loadLocalSlot(activeGameHash, 'dos')
      return saved?.data ?? null
    }
    return null
  }

  const isNativeSidebarExpanded = (): boolean => Boolean(activeContainer?.querySelector('.sidebar'))

  const closeOpenNativeFrame = () => {
    if (!activeContainer?.querySelector('.frame')) return
    const activeFrameBtn = activeContainer.querySelector<HTMLElement>(
      '.sidebar .contentbar ~ .sidebar-button.sidebar-highlight',
    )
    activeFrameBtn?.click()
  }

  const toggleNativeSidebar = (collapseToKiosk = false): boolean => {
    if (!dosInstance) return false
    if (isNativeSidebarExpanded()) {
      closeOpenNativeFrame()
      if (collapseToKiosk) {
        dosInstance.setKiosk?.(true)
      } else {
        dosInstance.setThinSidebar?.(true)
      }
      return false
    }
    dosInstance.setKiosk?.(false)
    dosInstance.setThinSidebar?.(false)
    return true
  }

  const sendKey = (keyCode: number, pressed: boolean) => {
    commandInterface?.sendKeyEvent?.(keyCode, pressed)
  }

  const stop = async (persistFirst = true) => {
    if (persistFirst && dosInstance && isReady.value) {
      await saveNow().catch(() => undefined)
    }

    try {
      await dosInstance?.stop?.()
    } catch {
      // Ignore teardown errors
    }

    dosInstance = null
    commandInterface = null
    activeContainer = null
    lastPersistedSignature = null
    isReady.value = false
    isLoading.value = false

    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
      objectUrl = null
    }
  }

  return {
    isLoading,
    isReady,
    statusMessage,
    errorMessage,
    getCommandInterface: () => commandInterface,
    isNativeSidebarExpanded,
    toggleNativeSidebar,
    start,
    stop,
    saveNow,
    sendKey,
  }
}
