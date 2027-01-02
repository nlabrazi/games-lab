<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useConsoleEmulator } from '~/composables/useConsoleEmulator'
import { useDosEmulator } from '~/composables/useDosEmulator'
import { useFullscreen } from '~/composables/useFullscreen'
import { useGamepad } from '~/composables/useGamepad'
import { useLibrary } from '~/composables/useLibrary'
import { getSystemDefinition } from '~/data/systems'
import type {
  CloudSaveMeta,
  DosCustomShortcut,
  DosMouseMode,
  LibraryGame,
  LocalSaveRecord,
  SaveSlotId,
  SlotSyncSummary,
} from '~/types/emulator'
import {
  createDosDirectClickScheduler,
  DOS_DIRECT_MOTION_SETTLE_MS,
  DOS_DIRECT_TAP_MAX_DURATION_MS,
  DOS_DIRECT_TAP_MAX_MOVE_PX,
  projectClientPointToCanvas,
} from '~/utils/dos-mouse'
import { DOS_PROMPT_SENTINEL } from '~/utils/dos-zip'
import { computeSha256Hex } from '~/utils/game-hash'
import { resolveSaveKey } from '~/utils/game-identity'
import { getLibraryGame, readRomBinary } from '~/utils/rom-storage'
import {
  CloudSaveConflictError,
  CONSOLE_STATE_SLOTS,
  deleteLocalSlot,
  exportSaveToDownload,
  listCloudSavesForGame,
  listLocalSavesForGame,
  loadLocalSlot,
  pullSlotFromCloud,
  pushSlotToCloud,
  reconcileGameSaves,
  saveLocalSlot,
  shouldAutoPullCloudSlot,
  shouldAutoRestoreAutosave,
  shouldPersistSlotUpdate,
} from '~/utils/save-store'

const route = useRoute()
const gameHash = computed(() => String(route.params.id ?? ''))
const saveKey = computed(() => (game.value ? resolveSaveKey(game.value) : gameHash.value))

const playerShellRef = ref<HTMLElement | null>(null)
const stageRef = ref<HTMLElement | null>(null)
const consoleCanvasRef = ref<HTMLCanvasElement | null>(null)
const dosContainerRef = ref<HTMLDivElement | null>(null)

const game = ref<LibraryGame | null>(null)
const loadError = ref('')
const isPortrait = ref(false)
const headerCollapsedPref = ref<boolean | null>(null)
const savesDrawerOpen = ref(false)
const cloudDialogOpen = ref(false)
const helpDialogOpen = ref(false)
const dosRightClickArmed = ref(false)
const dosMouseMode = ref<DosMouseMode>('direct')
const dosLandscapeBarOpen = ref(false)
const dosNativeSidebarOpen = ref(false)
const toastMessage = ref('')
const drawerStatusMessage = ref('')
const drawerErrorMessage = ref('')
const busySlot = ref<SaveSlotId | null>(null)
const localSaves = ref<LocalSaveRecord[]>([])
const cloudSaves = ref<CloudSaveMeta[]>([])

let toastTimeout: ReturnType<typeof setTimeout> | null = null
let autoSaveInterval: ReturnType<typeof setInterval> | null = null
let consoleAutosaveTickCount = 0
let autosaveRestoreTimer: ReturnType<typeof setTimeout> | null = null
let isPersistingAutosave = false
let lastSramSha: string | null = null
let lastAutosaveSha: string | null = null
let sessionStartedAt = 0
let orientationQuery: MediaQueryList | null = null
let stageResizeObserver: ResizeObserver | null = null
let resizeRafId: number | null = null
let wakeLockSentinel: WakeLockSentinel | null = null
let autoPausedByVisibility = false

const { touchLastPlayed, updateDosConfig, importFiles } = useLibrary()
const missingRomInputRef = ref<HTMLInputElement | null>(null)

const handleLoadMissingRom = async (event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.length) return
  const files = Array.from(input.files)
  input.value = ''
  const result = await importFiles(files)
  const imported = result.imported[0]
  if (imported) {
    if (imported.gameHash === gameHash.value) {
      window.location.reload()
    } else {
      await navigateTo(`/play/${imported.gameHash}`)
    }
  } else if (result.errors[0]) {
    loadError.value = result.errors[0].message
  }
}
const {
  configured: cloudConfigured,
  authenticated: cloudAuthenticated,
  refreshSession,
} = useCloudAuth()
const {
  isFullscreen,
  isSupported: fullscreenSupported,
  toggleFullscreen,
} = useFullscreen({
  target: () => playerShellRef.value,
})
const { hasPhysicalGamepad, connectedNames, isTouchDevice, showTouchOverlay } = useGamepad()

const consoleEmu = useConsoleEmulator()
const dosEmu = useDosEmulator({
  onSavePersisted: async () => {
    await refreshSaveSummaries()
    if (cloudAuthenticated.value && game.value) {
      const local = await loadLocalSlot(saveKey.value, 'dos')
      if (local) {
        try {
          await pushSlotToCloud(local, {
            gameTitle: game.value.title,
            systemId: game.value.systemId,
          })
          await refreshSaveSummaries()
          showToast('Sauvegarde MS-DOS synchronisée ☁')
        } catch {
          // Keep local save when offline or on cloud conflict
        }
      }
    }
  },
})

const system = computed(() => (game.value ? getSystemDefinition(game.value.systemId) : null))
const isDos = computed(() => system.value?.engine === 'jsdos')
const isReady = computed(() => (isDos.value ? dosEmu.isReady.value : consoleEmu.isReady.value))
const statusMessage = computed(() =>
  isDos.value ? dosEmu.statusMessage.value : consoleEmu.statusMessage.value,
)
const errorMessage = computed(
  () =>
    loadError.value || (isDos.value ? dosEmu.errorMessage.value : consoleEmu.errorMessage.value),
)

const isHeaderCollapsed = computed(() => {
  if (errorMessage.value || !isReady.value) return false
  if (headerCollapsedPref.value !== null) return headerCollapsedPref.value
  return isFullscreen.value || (isTouchDevice.value && !isPortrait.value)
})

const toggleHeaderCollapsed = () => {
  headerCollapsedPref.value = !isHeaderCollapsed.value
}

const isTouchControlsVisible = computed(() =>
  isDos.value && !isPortrait.value ? dosLandscapeBarOpen.value : showTouchOverlay.value,
)

const handleToggleTouchControls = () => {
  if (isDos.value && !isPortrait.value) {
    dosLandscapeBarOpen.value = !dosLandscapeBarOpen.value
    if (dosLandscapeBarOpen.value && !showTouchOverlay.value) {
      showTouchOverlay.value = true
    }
    return
  }
  showTouchOverlay.value = !showTouchOverlay.value
}

const handleToggleDosNativeSidebar = () => {
  dosNativeSidebarOpen.value = dosEmu.toggleNativeSidebar(isTouchDevice.value)
}

const startDosSession = async (targetGame: LibraryGame, romBytes: Uint8Array) => {
  if (!dosContainerRef.value) return
  dosNativeSidebarOpen.value = false
  await dosEmu.start(dosContainerRef.value, targetGame, romBytes, {
    isTouchDevice: isTouchDevice.value,
  })
}

const activeSlots = computed<readonly SaveSlotId[]>(() =>
  isDos.value ? (['dos'] as const) : (['sram', ...CONSOLE_STATE_SLOTS] as const),
)

const slotSummaries = computed<SlotSyncSummary[]>(() =>
  reconcileGameSaves(localSaves.value, cloudSaves.value, activeSlots.value),
)

const showToast = (message: string) => {
  toastMessage.value = message
  if (toastTimeout) clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => {
    toastMessage.value = ''
    toastTimeout = null
  }, 2600)
}

const refreshSaveSummaries = async () => {
  if (!game.value) return
  localSaves.value = await listLocalSavesForGame(saveKey.value)
  if (cloudAuthenticated.value) {
    cloudSaves.value = await listCloudSavesForGame(saveKey.value).catch(() => [])
  } else {
    cloudSaves.value = []
  }
}

const persistActiveBatterySave = async (pushCloudIfPossible = true) => {
  if (!game.value || !isReady.value) return

  if (isDos.value) {
    await dosEmu.saveNow()
    return
  }

  const sram = await consoleEmu.captureSram()
  if (!sram || sram.byteLength === 0) return

  const nextSha = await computeSha256Hex(sram)
  const existing = await loadLocalSlot(saveKey.value, 'sram')
  if (
    !shouldPersistSlotUpdate(existing ?? (lastSramSha ? { sha256: lastSramSha } : null), nextSha)
  ) {
    return
  }
  lastSramSha = nextSha

  const saved = await saveLocalSlot({
    gameHash: saveKey.value,
    slot: 'sram',
    data: sram,
  })
  if (pushCloudIfPossible && cloudAuthenticated.value) {
    await pushSlotToCloud(saved, {
      gameTitle: game.value.title,
      systemId: game.value.systemId,
    }).catch(() => undefined)
  }
  await refreshSaveSummaries()
}

const persistConsoleAutosave = async (pushCloudIfPossible = true) => {
  if (
    !game.value ||
    isDos.value ||
    !consoleEmu.isReady.value ||
    !system.value?.supportsSaveStates ||
    isPersistingAutosave
  ) {
    return
  }

  isPersistingAutosave = true
  try {
    const captured = await consoleEmu.captureState().catch(() => null)
    if (!captured || captured.data.byteLength === 0) return

    const nextSha = await computeSha256Hex(captured.data)
    const existing = await loadLocalSlot(saveKey.value, 'autosave')
    if (
      !shouldPersistSlotUpdate(
        existing ?? (lastAutosaveSha ? { sha256: lastAutosaveSha } : null),
        nextSha,
      )
    ) {
      return
    }
    lastAutosaveSha = nextSha

    const saved = await saveLocalSlot({
      gameHash: saveKey.value,
      slot: 'autosave',
      data: captured.data,
      thumbnailDataUrl: captured.thumbnailDataUrl,
    })
    if (pushCloudIfPossible && cloudAuthenticated.value) {
      await pushSlotToCloud(saved, {
        gameTitle: game.value.title,
        systemId: game.value.systemId,
      }).catch(() => undefined)
    }
    await refreshSaveSummaries()
  } finally {
    isPersistingAutosave = false
  }
}

const handleSaveSlot = async (slot: SaveSlotId) => {
  if (!game.value || !isReady.value) return
  busySlot.value = slot
  drawerStatusMessage.value = ''
  drawerErrorMessage.value = ''

  try {
    let record: LocalSaveRecord | null = null

    if (slot === 'dos') {
      const data = await dosEmu.saveNow({ force: true, notify: false })
      if (!data) {
        throw new Error(
          "Aucune sauvegarde détectée sur le disque C:. Sauvegarde d'abord dans le menu du jeu avant d'enregistrer ici.",
        )
      }
      record = await loadLocalSlot(saveKey.value, 'dos')
    } else if (slot === 'sram') {
      const sram = await consoleEmu.captureSram()
      if (!sram) throw new Error("Ce jeu n'a pas encore généré de sauvegarde SRAM.")
      record = await saveLocalSlot({ gameHash: saveKey.value, slot: 'sram', data: sram })
    } else {
      const captured = await consoleEmu.captureState()
      if (!captured) throw new Error('Impossible de capturer un état pour ce jeu.')
      record = await saveLocalSlot({
        gameHash: saveKey.value,
        slot,
        data: captured.data,
        thumbnailDataUrl: captured.thumbnailDataUrl,
      })
    }

    if (record && cloudAuthenticated.value) {
      try {
        await pushSlotToCloud(record, {
          gameTitle: game.value.title,
          systemId: game.value.systemId,
        })
        drawerStatusMessage.value = 'Sauvegarde enregistrée en local et synchronisée sur le cloud.'
      } catch (error) {
        if (error instanceof CloudSaveConflictError) {
          drawerErrorMessage.value = error.message
        } else {
          drawerStatusMessage.value = 'Sauvegarde enregistrée en local (sync cloud indisponible).'
        }
      }
    } else {
      drawerStatusMessage.value = 'Sauvegarde enregistrée localement.'
    }

    await refreshSaveSummaries()
    showToast('Partie sauvegardée')
  } catch (error) {
    drawerErrorMessage.value =
      error instanceof Error ? error.message : 'Erreur lors de la sauvegarde.'
  } finally {
    busySlot.value = null
  }
}

const handleLoadSlot = async (slot: SaveSlotId) => {
  if (!game.value || !isReady.value || isDos.value) return
  busySlot.value = slot
  drawerStatusMessage.value = ''
  drawerErrorMessage.value = ''

  try {
    const local = await loadLocalSlot(saveKey.value, slot)
    if (!local) throw new Error('Aucune sauvegarde locale trouvée pour ce slot.')
    await consoleEmu.restoreState(local.data)
    savesDrawerOpen.value = false
    showToast(`Slot ${slot} chargé`)
  } catch (error) {
    drawerErrorMessage.value =
      error instanceof Error ? error.message : 'Erreur au chargement du slot.'
  } finally {
    busySlot.value = null
  }
}

const handleExportSlot = async (slot: SaveSlotId) => {
  if (!game.value) return
  const local = await loadLocalSlot(saveKey.value, slot)
  if (!local) return
  exportSaveToDownload(local, game.value.title)
  drawerStatusMessage.value = 'Fichier de sauvegarde téléchargé.'
}

const handleImportSlot = async (slot: SaveSlotId, file: File) => {
  if (!game.value || file.size === 0) return
  busySlot.value = slot
  drawerStatusMessage.value = ''
  drawerErrorMessage.value = ''

  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    await saveLocalSlot({
      gameHash: saveKey.value,
      slot,
      data: bytes,
    })
    if (!isDos.value && slot !== 'sram' && isReady.value) {
      await consoleEmu.restoreState(bytes)
    } else if (
      isDos.value &&
      slot === 'dos' &&
      dosContainerRef.value &&
      cachedDosRomBytes &&
      game.value
    ) {
      await startDosSession(game.value, cachedDosRomBytes)
    } else if (
      !isDos.value &&
      slot === 'sram' &&
      consoleCanvasRef.value &&
      cachedConsoleRomBytes &&
      game.value
    ) {
      await consoleEmu.start(consoleCanvasRef.value, game.value, cachedConsoleRomBytes, bytes)
    }
    await refreshSaveSummaries()
    drawerStatusMessage.value =
      slot === 'sram' || slot === 'dos'
        ? 'Sauvegarde importée et rechargée.'
        : 'État importé et chargé.'
  } catch (error) {
    drawerErrorMessage.value =
      error instanceof Error ? error.message : "Impossible d'importer ce fichier."
  } finally {
    busySlot.value = null
  }
}

const handlePushCloud = async (slot: SaveSlotId, force: boolean) => {
  if (!game.value) return
  busySlot.value = slot
  drawerStatusMessage.value = ''
  drawerErrorMessage.value = ''

  try {
    const local = await loadLocalSlot(saveKey.value, slot)
    if (!local) throw new Error('Aucune sauvegarde locale à envoyer.')
    await pushSlotToCloud(local, {
      gameTitle: game.value.title,
      systemId: game.value.systemId,
      force,
    })
    await refreshSaveSummaries()
    drawerStatusMessage.value = 'Sauvegarde envoyée sur le cloud.'
  } catch (error) {
    drawerErrorMessage.value =
      error instanceof Error ? error.message : 'Échec de synchronisation cloud.'
  } finally {
    busySlot.value = null
  }
}

const handlePullCloud = async (slot: SaveSlotId) => {
  if (!game.value) return
  busySlot.value = slot
  drawerStatusMessage.value = ''
  drawerErrorMessage.value = ''

  try {
    const pulled = await pullSlotFromCloud(saveKey.value, slot)
    await refreshSaveSummaries()
    if (!isDos.value && slot !== 'sram' && isReady.value) {
      await consoleEmu.restoreState(pulled.data)
      savesDrawerOpen.value = false
      drawerStatusMessage.value = 'Sauvegarde cloud récupérée et chargée.'
      showToast(`Slot ${slot} chargé depuis le cloud`)
    } else if (
      isDos.value &&
      slot === 'dos' &&
      dosContainerRef.value &&
      cachedDosRomBytes &&
      game.value
    ) {
      // Restart DOSBox with persistFirst=false so the pulled save is applied immediately without being overwritten
      savesDrawerOpen.value = false
      await startDosSession(game.value, cachedDosRomBytes)
      drawerStatusMessage.value = 'Sauvegarde disque MS-DOS récupérée et rechargée.'
      showToast('Sauvegarde MS-DOS chargée ☁')
    } else if (
      !isDos.value &&
      slot === 'sram' &&
      consoleCanvasRef.value &&
      cachedConsoleRomBytes &&
      game.value
    ) {
      savesDrawerOpen.value = false
      await consoleEmu.start(consoleCanvasRef.value, game.value, cachedConsoleRomBytes, pulled.data)
      drawerStatusMessage.value = 'Sauvegarde SRAM cloud récupérée et rechargée.'
      showToast('Sauvegarde SRAM chargée ☁')
    } else {
      drawerStatusMessage.value =
        'Sauvegarde cloud récupérée en local. Relance le jeu si besoin pour charger cette SRAM.'
    }
  } catch (error) {
    drawerErrorMessage.value =
      error instanceof Error ? error.message : 'Impossible de récupérer la sauvegarde cloud.'
  } finally {
    busySlot.value = null
  }
}

const handleDeleteSlot = async (slot: SaveSlotId) => {
  if (!game.value) return
  busySlot.value = slot
  try {
    await deleteLocalSlot(saveKey.value, slot)
    await refreshSaveSummaries()
    drawerStatusMessage.value = 'Sauvegarde locale supprimée.'
  } finally {
    busySlot.value = null
  }
}

const handleQuickSave = () => handleSaveSlot('slot-1')
const handleQuickLoad = () => handleLoadSlot('slot-1')

let dosCursorX = 0.5
let dosCursorY = 0.5
let cachedDosRomBytes: Uint8Array | null = null
let cachedConsoleRomBytes: Uint8Array | null = null

const dosClickScheduler = createDosDirectClickScheduler({
  move: (x, y) => {
    dosCursorX = x
    dosCursorY = y
    dosEmu.getCommandInterface()?.sendMouseMotion?.(x, y)
  },
  button: (button, pressed) => {
    dosEmu.getCommandInterface()?.sendMouseButton?.(button, pressed)
  },
})

const resolveDosCanvasRect = () => {
  const canvasTarget = dosContainerRef.value?.querySelector('canvas')
  const target = canvasTarget ?? dosContainerRef.value
  return target ? target.getBoundingClientRect() : null
}

const handleDosMouseMove = (dx: number, dy: number) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseMotion) return
  dosCursorX = Math.max(0, Math.min(1, dosCursorX + dx))
  dosCursorY = Math.max(0, Math.min(1, dosCursorY + dy))
  ci.sendMouseMotion(dosCursorX, dosCursorY)
}

const handleDosMousePoint = (clientX: number, clientY: number) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseMotion) return
  const projected = projectClientPointToCanvas(clientX, clientY, resolveDosCanvasRect())
  if (!projected) return
  dosCursorX = projected.x
  dosCursorY = projected.y
  ci.sendMouseMotion(projected.x, projected.y)
}

const handleDosMouseTapAt = (clientX: number, clientY: number, button: 0 | 1, heldMs = 0) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseMotion || !ci?.sendMouseButton) return
  const projected = projectClientPointToCanvas(clientX, clientY, resolveDosCanvasRect())
  if (!projected) return
  dosClickScheduler.clickAt(projected.x, projected.y, button, { alreadySettledMs: heldMs })
}

const handleDosMouseButton = (button: 0 | 1, pressed: boolean) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseButton) return
  dosClickScheduler.cancel()
  ci.sendMouseMotion?.(dosCursorX, dosCursorY)
  ci.sendMouseButton(button, pressed)
}

const handleDosMouseClick = (button: 0 | 1) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseButton) return
  dosClickScheduler.clickAt(dosCursorX, dosCursorY, button, {
    alreadySettledMs: DOS_DIRECT_MOTION_SETTLE_MS,
  })
}

const handleUpdateDosMouseMode = (mode: DosMouseMode) => {
  dosMouseMode.value = mode
  if (!game.value || game.value.dosMouseMode === mode) return
  void updateDosConfig(game.value.gameHash, { dosMouseMode: mode }).then((updated) => {
    if (updated) {
      game.value = updated
    }
  })
}

const handleUpdateDosShortcuts = async (shortcuts: DosCustomShortcut[]) => {
  if (!game.value) return
  const updated = await updateDosConfig(game.value.gameHash, { dosShortcuts: shortcuts })
  if (updated) {
    game.value = updated
  }
}

const handleChangeDosExecutable = async (executable: string) => {
  if (!game.value || !executable || executable === game.value.dosExecutable) return
  dosClickScheduler.cancel()
  const updated = await updateDosConfig(game.value.gameHash, {
    dosExecutable: executable,
    dosAutoexec: '',
  })
  if (updated) {
    game.value = updated
    showToast(
      executable === DOS_PROMPT_SENTINEL ? 'Invite MS-DOS (C:\\>)' : `Lancement : ${executable}`,
    )
    if (dosContainerRef.value && cachedDosRomBytes) {
      await startDosSession(updated, cachedDosRomBytes)
    }
  }
}

// Intercept touch events directly on the DOS container in portrait Direct mode
// (or whenever right-click is armed) so js-dos's buggy native letterbox mapping
// never intercepts direct taps.
const containerDirectPointers = new Map<number, { x: number; y: number }>()
let containerDirectStartTime = 0
let containerDirectMovedPx = 0
let containerDirectMaxPointers = 0
let containerDirectLastPoint = { x: 0, y: 0 }

const shouldInterceptDosContainerTouch = (event: PointerEvent): boolean => {
  if (!isDos.value || dosNativeSidebarOpen.value) return false
  if (dosRightClickArmed.value) return true
  if (containerDirectPointers.has(event.pointerId)) return true
  return (
    dosMouseMode.value === 'direct' &&
    event.pointerType !== 'mouse' &&
    (isPortrait.value || !showTouchOverlay.value)
  )
}

const handleDosContainerPointerDown = (event: PointerEvent) => {
  if (!shouldInterceptDosContainerTouch(event)) return

  event.preventDefault()
  event.stopPropagation()

  // Desktop mouse click with right-click armed: click right away
  if (dosRightClickArmed.value && event.pointerType === 'mouse') {
    handleDosMouseTapAt(event.clientX, event.clientY, 1, 0)
    dosRightClickArmed.value = false
    return
  }

  if (containerDirectPointers.size === 0) {
    containerDirectStartTime = performance.now()
    containerDirectMovedPx = 0
    containerDirectMaxPointers = 0
    containerDirectLastPoint = { x: event.clientX, y: event.clientY }
    handleDosMousePoint(event.clientX, event.clientY)
  }
  containerDirectPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  containerDirectMaxPointers = Math.max(containerDirectMaxPointers, containerDirectPointers.size)
}

const handleDosContainerPointerMove = (event: PointerEvent) => {
  const prev = containerDirectPointers.get(event.pointerId)
  if (!prev) return

  event.preventDefault()
  event.stopPropagation()

  const dxPx = event.clientX - prev.x
  const dyPx = event.clientY - prev.y
  containerDirectPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  containerDirectMovedPx += Math.hypot(dxPx, dyPx)

  if (containerDirectPointers.size === 1) {
    containerDirectLastPoint = { x: event.clientX, y: event.clientY }
    handleDosMousePoint(event.clientX, event.clientY)
  }
}

const handleDosContainerPointerUp = (event: PointerEvent) => {
  if (!containerDirectPointers.has(event.pointerId)) return

  event.preventDefault()
  event.stopPropagation()
  containerDirectPointers.delete(event.pointerId)

  if (containerDirectPointers.size === 0 && event.type === 'pointerup') {
    const elapsed = performance.now() - containerDirectStartTime
    const isTap =
      elapsed < DOS_DIRECT_TAP_MAX_DURATION_MS &&
      containerDirectMovedPx < DOS_DIRECT_TAP_MAX_MOVE_PX
    if (isTap) {
      const button: 0 | 1 = containerDirectMaxPointers >= 2 || dosRightClickArmed.value ? 1 : 0
      if (dosRightClickArmed.value && button === 1) {
        dosRightClickArmed.value = false
      }
      handleDosMouseTapAt(containerDirectLastPoint.x, containerDirectLastPoint.y, button, elapsed)
    }
  }
}

const acquireWakeLock = async () => {
  if (
    typeof navigator === 'undefined' ||
    !('wakeLock' in navigator) ||
    !navigator.wakeLock?.request ||
    document.visibilityState !== 'visible' ||
    wakeLockSentinel
  ) {
    return
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen')
    wakeLockSentinel = sentinel
    sentinel.addEventListener(
      'release',
      () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null
        }
      },
      { once: true },
    )
  } catch {
    // Wake Lock unsupported or denied — silently ignore
  }
}

const releaseWakeLock = async () => {
  const current = wakeLockSentinel
  wakeLockSentinel = null
  if (current) {
    await current.release().catch(() => undefined)
  }
}

const scheduleConsoleResize = () => {
  if (isDos.value || !consoleEmu.isReady.value || !stageRef.value) return
  if (resizeRafId !== null) cancelAnimationFrame(resizeRafId)
  resizeRafId = requestAnimationFrame(() => {
    resizeRafId = null
    if (!stageRef.value || !consoleEmu.isReady.value) return
    const rect = stageRef.value.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      consoleEmu.resize(rect.width, rect.height)
    }
  })
}

const handleVisibilityChange = () => {
  if (document.visibilityState === 'hidden') {
    if (!isDos.value && consoleEmu.isReady.value) {
      void persistConsoleAutosave(true)
    }
    void persistActiveBatterySave(true)
    if (!isDos.value && consoleEmu.isReady.value && !consoleEmu.isPaused.value) {
      consoleEmu.pause()
      autoPausedByVisibility = true
    }
    void releaseWakeLock()
  } else if (document.visibilityState === 'visible') {
    if (autoPausedByVisibility && !isDos.value && consoleEmu.isReady.value) {
      consoleEmu.resume()
      autoPausedByVisibility = false
    }
    if (isReady.value) {
      void acquireWakeLock()
    }
  }
}

const handlePageHide = () => {
  if (!isDos.value && consoleEmu.isReady.value) {
    void persistConsoleAutosave(true)
  }
  void persistActiveBatterySave(true)
}

const updateOrientation = () => {
  if (typeof window === 'undefined') return
  isPortrait.value = window.matchMedia('(orientation: portrait)').matches
  headerCollapsedPref.value = null
  scheduleConsoleResize()
}

watch(isReady, (ready) => {
  if (ready) {
    void acquireWakeLock()
    scheduleConsoleResize()
  } else {
    void releaseWakeLock()
  }
})

watch(isFullscreen, () => {
  headerCollapsedPref.value = null
  scheduleConsoleResize()
})

onMounted(async () => {
  updateOrientation()
  orientationQuery = window.matchMedia('(orientation: portrait)')
  orientationQuery.addEventListener('change', updateOrientation)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pagehide', handlePageHide)

  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    stageResizeObserver = new ResizeObserver(() => {
      scheduleConsoleResize()
    })
    stageResizeObserver.observe(stageRef.value)
  }

  await refreshSession()

  const found = await getLibraryGame(gameHash.value)
  if (!found) {
    loadError.value =
      "Ce jeu n'est pas stocké sur cet appareil. Charge la ROM depuis le hub pour y jouer ici."
    return
  }
  game.value = found
  dosMouseMode.value = found.dosMouseMode ?? 'direct'
  dosLandscapeBarOpen.value =
    isTouchDevice.value && !hasPhysicalGamepad.value && dosMouseMode.value !== 'direct'

  const romBytes = await readRomBinary(found.gameHash)
  if (!romBytes || romBytes.byteLength === 0) {
    loadError.value = 'Le fichier ROM local est introuvable. Réimporte le jeu depuis le hub.'
    return
  }

  await refreshSaveSummaries()

  // Auto-pull initial or newer SRAM / DOS save (and console autosave) from cloud without overwriting local progress
  const activeSaveKey = resolveSaveKey(found)
  const targetSystem = getSystemDefinition(found.systemId)
  const primarySlot: SaveSlotId = targetSystem.engine === 'jsdos' ? 'dos' : 'sram'
  let initialPrimarySave = await loadLocalSlot(activeSaveKey, primarySlot)
  const cloudPrimaryMeta = cloudSaves.value.find((s) => s.slot === primarySlot) ?? null
  if (cloudAuthenticated.value && shouldAutoPullCloudSlot(initialPrimarySave, cloudPrimaryMeta)) {
    const pulled = await pullSlotFromCloud(activeSaveKey, primarySlot).catch(() => null)
    if (pulled) {
      initialPrimarySave = pulled
      showToast('Sauvegarde cloud récupérée')
      await refreshSaveSummaries()
    }
  }
  lastSramSha = primarySlot === 'sram' ? (initialPrimarySave?.sha256 ?? null) : null

  let initialAutosave: LocalSaveRecord | null = null
  if (targetSystem.supportsSaveStates) {
    initialAutosave = await loadLocalSlot(activeSaveKey, 'autosave')
    const cloudAutoMeta = cloudSaves.value.find((s) => s.slot === 'autosave') ?? null
    if (cloudAuthenticated.value && shouldAutoPullCloudSlot(initialAutosave, cloudAutoMeta)) {
      const pulledAuto = await pullSlotFromCloud(activeSaveKey, 'autosave').catch(() => null)
      if (pulledAuto) {
        initialAutosave = pulledAuto
        await refreshSaveSummaries()
      }
    }
    lastAutosaveSha = initialAutosave?.sha256 ?? null
  }

  sessionStartedAt = Date.now()
  void touchLastPlayed(found.gameHash, 0)

  if (targetSystem.engine === 'jsdos') {
    cachedDosRomBytes = romBytes
    await startDosSession(found, romBytes)
  } else if (consoleCanvasRef.value) {
    cachedConsoleRomBytes = romBytes
    const started = await consoleEmu.start(
      consoleCanvasRef.value,
      found,
      romBytes,
      initialPrimarySave?.data,
    )
    if (started && shouldAutoRestoreAutosave(initialAutosave, initialPrimarySave)) {
      const stateBytes = initialAutosave?.data
      if (stateBytes) {
        autosaveRestoreTimer = setTimeout(() => {
          autosaveRestoreTimer = null
          if (!consoleEmu.isReady.value) return
          void consoleEmu
            .restoreState(stateBytes)
            .then((restored) => {
              if (restored) {
                showToast('Partie reprise (autosave)')
              }
            })
            .catch(() => {
              // Core version mismatch or unsupported state: keep running safely with SRAM fallback
              showToast('Reprise sur la sauvegarde cartouche (SRAM)')
            })
        }, 250)
      }
    }
  }

  consoleAutosaveTickCount = 0
  autoSaveInterval = setInterval(() => {
    if (document.visibilityState !== 'visible') return
    void persistActiveBatterySave(true)
    consoleAutosaveTickCount += 1
    if (!isDos.value && !consoleEmu.isPaused.value && consoleAutosaveTickCount % 2 === 0) {
      void persistConsoleAutosave(true)
    }
  }, 60_000)
})

onBeforeUnmount(async () => {
  dosClickScheduler.cancel()
  if (autoSaveInterval) clearInterval(autoSaveInterval)
  if (autosaveRestoreTimer) clearTimeout(autosaveRestoreTimer)
  if (toastTimeout) clearTimeout(toastTimeout)
  if (resizeRafId !== null) cancelAnimationFrame(resizeRafId)
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
  orientationQuery?.removeEventListener('change', updateOrientation)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pagehide', handlePageHide)
  void releaseWakeLock()

  if (game.value && sessionStartedAt > 0) {
    const elapsedSeconds = Math.round((Date.now() - sessionStartedAt) / 1000)
    void touchLastPlayed(game.value.gameHash, elapsedSeconds)
  }

  if (isDos.value) {
    await dosEmu.stop(true)
  } else {
    await persistConsoleAutosave(true).catch(() => undefined)
    await persistActiveBatterySave(true).catch(() => undefined)
    await consoleEmu.stop()
  }
})
</script>

<template>
  <div
    ref="playerShellRef"
    class="player-shell relative flex h-dvh w-full flex-col overflow-hidden bg-black text-slate-100"
  >
    <!-- Floating reopen button when top bar is collapsed in landscape / fullscreen -->
    <button
      v-if="isHeaderCollapsed"
      type="button"
      aria-label="Afficher la barre du lecteur"
      class="fixed z-40 min-h-0 rounded-full border border-neon-cyan/45 bg-dark/75 px-3 py-1.5 text-xs font-semibold text-neon-cyan shadow-lg backdrop-blur-md"
      style="
        top: max(0.5rem, env(safe-area-inset-top, 0px));
        left: max(0.5rem, env(safe-area-inset-left, 0px));
      "
      @click="toggleHeaderCollapsed"
    >
      ☰
    </button>

    <!-- Compact player top bar -->
    <header
      v-show="!isHeaderCollapsed"
      class="z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-neon-cyan/20 bg-dark/95 px-2.5 py-2 backdrop-blur-sm"
      style="
        padding-top: max(0.5rem, env(safe-area-inset-top, 0px));
        padding-left: max(0.65rem, env(safe-area-inset-left, 0px));
        padding-right: max(0.65rem, env(safe-area-inset-right, 0px));
      "
    >
      <div class="flex min-w-0 items-center gap-2">
        <NuxtLink
          to="/"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-xs no-underline"
          aria-label="Retour au hub"
        >
          ← Hub
        </NuxtLink>

        <div v-if="game && system" class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span
              class="shrink-0 rounded px-1.5 py-0.5 font-pixel text-[9px]"
              :style="{
                backgroundColor: `${system.accentColor}26`,
                color: system.accentColor,
              }"
            >
              {{ system.shortName }}
            </span>
            <h1 class="truncate text-sm font-semibold text-white">{{ game.title }}</h1>
          </div>
          <p v-if="hasPhysicalGamepad" class="text-[11px] text-emerald-300">
            🎮 Manette détectée : {{ connectedNames[0] }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <select
          v-if="isDos && game"
          :value="game.dosExecutable || DOS_PROMPT_SENTINEL"
          aria-label="Choisir l'exécutable MS-DOS"
          class="max-w-[10.5rem] truncate rounded-lg border border-neon-cyan/40 bg-dark px-2 py-1.5 font-mono text-xs text-neon-cyan"
          @change="handleChangeDosExecutable(($event.target as HTMLSelectElement).value)"
        >
          <option :value="DOS_PROMPT_SENTINEL">Invite C:\&gt;</option>
          <option v-for="exe in game.dosExecutables ?? []" :key="exe" :value="exe">
            {{ exe }}
          </option>
        </select>

        <template v-if="!isDos && isReady">
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1.5 text-xs"
            :aria-label="consoleEmu.isPaused.value ? 'Reprendre' : 'Pause'"
            @click="consoleEmu.togglePause()"
          >
            {{ consoleEmu.isPaused.value ? '▶' : '⏸' }}
          </button>

          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1.5 text-xs"
            :class="consoleEmu.isFastForward.value ? 'border-neon-magenta text-pink-200' : ''"
            aria-label="Avance rapide"
            @click="consoleEmu.toggleFastForward()"
          >
            ⏩
          </button>

          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1.5 text-xs"
            :aria-label="consoleEmu.isMuted.value ? 'Activer le son' : 'Couper le son'"
            @click="consoleEmu.toggleMute()"
          >
            {{ consoleEmu.isMuted.value ? '🔇' : '🔊' }}
          </button>
        </template>

        <button
          v-if="isDos && isReady"
          type="button"
          class="retro-btn-secondary px-2.5 py-1.5 text-xs"
          :class="dosNativeSidebarOpen ? 'border-neon-cyan/60 text-neon-cyan' : ''"
          :aria-pressed="dosNativeSidebarOpen"
          aria-label="Afficher ou masquer les options js-dos"
          title="Options js-dos (souris, curseur, ratio, volume, CPU)"
          @click="handleToggleDosNativeSidebar"
        >
          ⚙ js-dos
        </button>

        <button
          type="button"
          class="retro-btn-primary px-3 py-1.5 text-xs"
          :disabled="!game"
          @click="savesDrawerOpen = true"
        >
          💾 Saves
        </button>

        <button
          type="button"
          class="retro-btn-secondary px-2.5 py-1.5 text-xs"
          :class="isTouchControlsVisible ? 'border-neon-cyan/60 text-neon-cyan' : ''"
          :aria-pressed="isTouchControlsVisible"
          aria-label="Afficher ou masquer la manette tactile"
          @click="handleToggleTouchControls"
        >
          🎮
        </button>

        <button
          type="button"
          class="retro-btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Afficher l'aide et les contrôles"
          @click="helpDialogOpen = true"
        >
          ?
        </button>

        <button
          v-if="fullscreenSupported"
          type="button"
          class="retro-btn-secondary px-2.5 py-1.5 text-xs"
          :aria-label="isFullscreen ? 'Quitter le plein écran' : 'Plein écran'"
          @click="toggleFullscreen"
        >
          {{ isFullscreen ? '⤓' : '⤢' }}
        </button>

        <button
          v-if="isReady"
          type="button"
          class="retro-btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Masquer la barre du lecteur"
          title="Masquer la barre du lecteur"
          @click="toggleHeaderCollapsed"
        >
          ▲
        </button>
      </div>
    </header>

    <!-- Emulator stage + adaptive portrait/landscape controls -->
    <div class="relative flex min-h-0 flex-1 flex-col">
      <div
        ref="stageRef"
        class="relative flex items-center justify-center bg-black"
        :class="
          isPortrait && showTouchOverlay
            ? isDos
              ? 'w-full shrink-0 basis-[42dvh] max-h-[50dvh]'
              : 'w-full shrink-0 basis-[44dvh] max-h-[52dvh]'
            : 'min-h-0 flex-1'
        "
      >
        <canvas
          v-show="!isDos"
          ref="consoleCanvasRef"
          class="emulator-canvas h-full w-full object-contain"
          :style="system ? { aspectRatio: system.aspectRatio } : undefined"
        />

        <div
          v-show="isDos"
          ref="dosContainerRef"
          class="h-full w-full"
          :class="isPortrait && dosMouseMode === 'direct' ? 'touch-none' : ''"
          @pointerdown.capture="handleDosContainerPointerDown"
          @pointermove.capture="handleDosContainerPointerMove"
          @pointerup.capture="handleDosContainerPointerUp"
          @pointercancel.capture="handleDosContainerPointerUp"
        />

        <!-- Toast feedback -->
        <div
          v-if="toastMessage"
          role="status"
          class="pointer-events-none absolute top-3 right-3 z-30 rounded-full border border-neon-cyan/50 bg-dark/90 px-3 py-1 text-xs font-medium text-neon-cyan shadow-lg"
        >
          {{ toastMessage }}
        </div>

        <!-- Loading / Error overlay -->
        <div
          v-if="statusMessage || errorMessage"
          class="absolute inset-0 z-20 flex items-center justify-center bg-dark/90 p-6 text-center"
        >
          <div class="retro-surface max-w-md rounded-2xl p-6">
            <p
              class="font-pixel text-xs leading-relaxed"
              :class="errorMessage ? 'text-rose-300' : 'text-neon-cyan'"
            >
              {{ errorMessage || statusMessage }}
            </p>
            <div v-if="errorMessage" class="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <input
                ref="missingRomInputRef"
                type="file"
                class="sr-only"
                aria-label="Charger la ROM locale"
                @change="handleLoadMissingRom"
              />
              <button
                type="button"
                class="retro-btn-primary text-sm"
                @click="missingRomInputRef?.click()"
              >
                📂 Charger la ROM locale
              </button>
              <NuxtLink
                to="/"
                class="retro-btn-secondary text-sm no-underline"
              >
                ← Retourner au hub
              </NuxtLink>
            </div>
          </div>
        </div>

        <!-- Landscape touch gamepad overlay (consoles) -->
        <VirtualGamepad
          v-if="!isDos && system && system.gamepadLayout !== 'dos' && showTouchOverlay && !isPortrait && isReady"
          :layout="system.gamepadLayout"
          mode="landscape"
          :accent-color="system.accentColor"
          :is-fast-forward="consoleEmu.isFastForward.value"
          :header-collapsed="isHeaderCollapsed"
          @button-change="consoleEmu.pressButton"
          @quick-save="handleQuickSave"
          @quick-load="handleQuickLoad"
          @toggle-fast-forward="consoleEmu.toggleFastForward()"
        />

        <!-- Landscape full-screen transparent Direct / Trackpad overlay & toggleable bottom bar (MS-DOS) -->
        <DosVirtualControls
          v-if="
            isDos &&
            (showTouchOverlay || dosLandscapeBarOpen) &&
            !dosNativeSidebarOpen &&
            !isPortrait &&
            isReady
          "
          v-model:right-click-armed="dosRightClickArmed"
          v-model:toolbar-open="dosLandscapeBarOpen"
          :mouse-mode="dosMouseMode"
          mode="landscape"
          :custom-shortcuts="game?.dosShortcuts ?? []"
          :executables="game?.dosExecutables ?? []"
          :active-executable="game?.dosExecutable ?? ''"
          @update:mouse-mode="handleUpdateDosMouseMode"
          @send-key="dosEmu.sendKey"
          @mouse-move="handleDosMouseMove"
          @mouse-point="handleDosMousePoint"
          @mouse-tap-at="handleDosMouseTapAt"
          @mouse-click="handleDosMouseClick"
          @mouse-button="handleDosMouseButton"
          @update-shortcuts="handleUpdateDosShortcuts"
          @change-executable="handleChangeDosExecutable"
        />
      </div>

      <!-- Portrait handheld dock below screen (never obscures gameplay!) -->
      <VirtualGamepad
        v-if="!isDos && system && system.gamepadLayout !== 'dos' && showTouchOverlay && isPortrait"
        :layout="system.gamepadLayout"
        mode="portrait"
        :accent-color="system.accentColor"
        :is-fast-forward="consoleEmu.isFastForward.value"
        @button-change="consoleEmu.pressButton"
        @quick-save="handleQuickSave"
        @quick-load="handleQuickLoad"
        @toggle-fast-forward="consoleEmu.toggleFastForward()"
      />

      <!-- Portrait DOS touch dock below screen (direct, trackpad, pad, custom shortcuts) -->
      <DosVirtualControls
        v-if="isDos && showTouchOverlay && isPortrait"
        v-model:right-click-armed="dosRightClickArmed"
        :mouse-mode="dosMouseMode"
        mode="portrait"
        :custom-shortcuts="game?.dosShortcuts ?? []"
        :executables="game?.dosExecutables ?? []"
        :active-executable="game?.dosExecutable ?? ''"
        @update:mouse-mode="handleUpdateDosMouseMode"
        @send-key="dosEmu.sendKey"
        @mouse-move="handleDosMouseMove"
        @mouse-point="handleDosMousePoint"
        @mouse-tap-at="handleDosMouseTapAt"
        @mouse-click="handleDosMouseClick"
        @mouse-button="handleDosMouseButton"
        @update-shortcuts="handleUpdateDosShortcuts"
        @change-executable="handleChangeDosExecutable"
      />
    </div>

    <SaveSlotsDrawer
      v-if="game"
      v-model:open="savesDrawerOpen"
      :game-title="game.title"
      :is-dos="isDos"
      :cloud-configured="cloudConfigured"
      :cloud-authenticated="cloudAuthenticated"
      :slots="slotSummaries"
      :busy-slot="busySlot"
      :status-message="drawerStatusMessage"
      :error-message="drawerErrorMessage"
      @save-slot="handleSaveSlot"
      @load-slot="handleLoadSlot"
      @export-slot="handleExportSlot"
      @import-slot="handleImportSlot"
      @push-cloud="handlePushCloud"
      @pull-cloud="handlePullCloud"
      @delete-slot="handleDeleteSlot"
      @open-cloud-auth="
        () => {
          savesDrawerOpen = false
          cloudDialogOpen = true
        }
      "
    />

    <CloudSyncDialog v-model:open="cloudDialogOpen" />
    <HelpFaqDialog v-model:open="helpDialogOpen" />
  </div>
</template>

<style scoped>
.player-shell {
  overscroll-behavior: none;
  touch-action: manipulation;
}

.emulator-canvas {
  image-rendering: pixelated;
  touch-action: none;
}
</style>
