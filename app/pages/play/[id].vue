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
  LibraryGame,
  LocalSaveRecord,
  SaveSlotId,
  SlotSyncSummary,
} from '~/types/emulator'
import { DOS_PROMPT_SENTINEL } from '~/utils/dos-zip'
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
} from '~/utils/save-store'

const route = useRoute()
const gameHash = computed(() => String(route.params.id ?? ''))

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
const toastMessage = ref('')
const drawerStatusMessage = ref('')
const drawerErrorMessage = ref('')
const busySlot = ref<SaveSlotId | null>(null)
const localSaves = ref<LocalSaveRecord[]>([])
const cloudSaves = ref<CloudSaveMeta[]>([])

let toastTimeout: ReturnType<typeof setTimeout> | null = null
let autoSaveInterval: ReturnType<typeof setInterval> | null = null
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
      const local = await loadLocalSlot(game.value.gameHash, 'dos')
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
  localSaves.value = await listLocalSavesForGame(game.value.gameHash)
  if (cloudAuthenticated.value) {
    cloudSaves.value = await listCloudSavesForGame(game.value.gameHash).catch(() => [])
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

  const saved = await saveLocalSlot({
    gameHash: game.value.gameHash,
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
      record = await loadLocalSlot(game.value.gameHash, 'dos')
    } else if (slot === 'sram') {
      const sram = await consoleEmu.captureSram()
      if (!sram) throw new Error("Ce jeu n'a pas encore généré de sauvegarde SRAM.")
      record = await saveLocalSlot({ gameHash: game.value.gameHash, slot: 'sram', data: sram })
    } else {
      const captured = await consoleEmu.captureState()
      if (!captured) throw new Error('Impossible de capturer un état pour ce jeu.')
      record = await saveLocalSlot({
        gameHash: game.value.gameHash,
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
    const local = await loadLocalSlot(game.value.gameHash, slot)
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
  const local = await loadLocalSlot(game.value.gameHash, slot)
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
      gameHash: game.value.gameHash,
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
      await dosEmu.start(dosContainerRef.value, game.value, cachedDosRomBytes)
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
    const local = await loadLocalSlot(game.value.gameHash, slot)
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
    const pulled = await pullSlotFromCloud(game.value.gameHash, slot)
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
      await dosEmu.start(dosContainerRef.value, game.value, cachedDosRomBytes)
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
    await deleteLocalSlot(game.value.gameHash, slot)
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

const handleDosMouseMove = (dx: number, dy: number) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseMotion) return
  dosCursorX = Math.max(0, Math.min(1, dosCursorX + dx))
  dosCursorY = Math.max(0, Math.min(1, dosCursorY + dy))
  ci.sendMouseMotion(dosCursorX, dosCursorY)
}

const handleDosMouseButton = (button: 0 | 1, pressed: boolean) => {
  const ci = dosEmu.getCommandInterface()
  if (!ci?.sendMouseButton) return
  ci.sendMouseMotion?.(dosCursorX, dosCursorY)
  ci.sendMouseButton(button, pressed)
}

const handleDosMouseClick = (button: 0 | 1) => {
  handleDosMouseButton(button, true)
  setTimeout(() => handleDosMouseButton(button, false), 35)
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
      await dosEmu.start(dosContainerRef.value, updated, cachedDosRomBytes)
    }
  }
}

const handleDosContainerPointerDown = (event: PointerEvent) => {
  if (!dosRightClickArmed.value || !isDos.value) return
  const ci = dosEmu.getCommandInterface()
  const canvasTarget = dosContainerRef.value?.querySelector('canvas')
  const target =
    canvasTarget ?? (event.target instanceof HTMLElement ? event.target : dosContainerRef.value)
  if (!ci?.sendMouseMotion || !ci?.sendMouseButton || !target) return

  event.preventDefault()
  event.stopPropagation()

  const rect = target.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)))
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)))
  dosCursorX = x
  dosCursorY = y
  ci.sendMouseMotion(x, y)
  ci.sendMouseButton(1, true)
  setTimeout(() => {
    ci.sendMouseButton?.(1, false)
    dosRightClickArmed.value = false
  }, 35)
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
    if (!isDos.value && consoleEmu.isReady.value && !consoleEmu.isPaused.value) {
      consoleEmu.pause()
      autoPausedByVisibility = true
    }
    void persistActiveBatterySave(true)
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

  const romBytes = await readRomBinary(found.gameHash)
  if (!romBytes || romBytes.byteLength === 0) {
    loadError.value = 'Le fichier ROM local est introuvable. Réimporte le jeu depuis le hub.'
    return
  }

  await refreshSaveSummaries()

  // Auto-pull initial or newer SRAM / DOS save from cloud without overwriting unsynced local progress
  const primarySlot: SaveSlotId =
    getSystemDefinition(found.systemId).engine === 'jsdos' ? 'dos' : 'sram'
  let initialPrimarySave = await loadLocalSlot(found.gameHash, primarySlot)
  const cloudPrimaryMeta = cloudSaves.value.find((s) => s.slot === primarySlot) ?? null
  if (cloudAuthenticated.value && shouldAutoPullCloudSlot(initialPrimarySave, cloudPrimaryMeta)) {
    const pulled = await pullSlotFromCloud(found.gameHash, primarySlot).catch(() => null)
    if (pulled) {
      initialPrimarySave = pulled
      showToast('Sauvegarde cloud récupérée')
      await refreshSaveSummaries()
    }
  }

  sessionStartedAt = Date.now()
  void touchLastPlayed(found.gameHash, 0)

  if (getSystemDefinition(found.systemId).engine === 'jsdos') {
    cachedDosRomBytes = romBytes
    if (dosContainerRef.value) {
      await dosEmu.start(dosContainerRef.value, found, romBytes)
    }
  } else if (consoleCanvasRef.value) {
    cachedConsoleRomBytes = romBytes
    await consoleEmu.start(consoleCanvasRef.value, found, romBytes, initialPrimarySave?.data)
  }

  autoSaveInterval = setInterval(() => {
    void persistActiveBatterySave(true)
  }, 60_000)
})

onBeforeUnmount(async () => {
  if (autoSaveInterval) clearInterval(autoSaveInterval)
  if (toastTimeout) clearTimeout(toastTimeout)
  if (resizeRafId !== null) cancelAnimationFrame(resizeRafId)
  stageResizeObserver?.disconnect()
  stageResizeObserver = null
  orientationQuery?.removeEventListener('change', updateOrientation)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  void releaseWakeLock()

  if (game.value && sessionStartedAt > 0) {
    const elapsedSeconds = Math.round((Date.now() - sessionStartedAt) / 1000)
    void touchLastPlayed(game.value.gameHash, elapsedSeconds)
  }

  if (isDos.value) {
    await dosEmu.stop(true)
  } else {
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
          :class="showTouchOverlay ? 'border-neon-cyan/60 text-neon-cyan' : ''"
          :aria-pressed="showTouchOverlay"
          aria-label="Afficher ou masquer la manette tactile"
          @click="showTouchOverlay = !showTouchOverlay"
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
          @pointerdown.capture="handleDosContainerPointerDown"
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

        <!-- Landscape full-screen transparent trackpad & floating pill (MS-DOS) -->
        <DosVirtualControls
          v-if="isDos && showTouchOverlay && !isPortrait && isReady"
          v-model:right-click-armed="dosRightClickArmed"
          mode="landscape"
          :custom-shortcuts="game?.dosShortcuts ?? []"
          :executables="game?.dosExecutables ?? []"
          :active-executable="game?.dosExecutable ?? ''"
          @send-key="dosEmu.sendKey"
          @mouse-move="handleDosMouseMove"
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

      <!-- Portrait DOS touch dock below screen (trackpad, direct, pad, custom shortcuts) -->
      <DosVirtualControls
        v-if="isDos && showTouchOverlay && isPortrait"
        v-model:right-click-armed="dosRightClickArmed"
        mode="portrait"
        :custom-shortcuts="game?.dosShortcuts ?? []"
        :executables="game?.dosExecutables ?? []"
        :active-executable="game?.dosExecutable ?? ''"
        @send-key="dosEmu.sendKey"
        @mouse-move="handleDosMouseMove"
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
