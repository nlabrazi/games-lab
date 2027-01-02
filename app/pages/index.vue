<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { HubSettingsTab } from '~/components/HubSettingsDialog.vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useLibrary } from '~/composables/useLibrary'
import {
  ACCEPT_ROM_FILES,
  getSystemAcceptFilter,
  getSystemDefinition,
  SYSTEMS,
} from '~/data/systems'
import type {
  ChannelId,
  CloudLinkSuggestion,
  DosCyclesPreset,
  LibraryGame,
  SystemId,
} from '~/types/emulator'
import { buildLibretroBoxartCandidates } from '~/utils/cover-art'

const {
  games,
  localGames,
  cloudHistory,
  isLoading,
  isImporting,
  isSyncingHistory,
  storageInfo,
  refreshLibrary,
  syncCloudLibrary,
  importFiles,
  relinkCloudGame,
  linkGameToCloudEntry,
  unlinkGameFromCloudEntry,
  confirmKeepSeparate,
  toggleFavorite,
  updateGameDetails,
  removeGame,
} = useLibrary()

const { configured, authenticated, refreshSession } = useCloudAuth()

const selectedChannel = ref<ChannelId>('all')
const onlyFavorites = ref(false)
const searchQuery = ref('')
const settingsDialogOpen = ref(false)
const settingsTab = ref<HubSettingsTab>('cloud')
const editingGame = ref<LibraryGame | null>(null)
const editDialogOpen = ref(false)
const feedbackMessage = ref('')
const importErrors = ref<Array<{ fileName: string; message: string }>>([])
const pendingAmbiguousZips = ref<File[]>([])
const pendingLinkSuggestions = ref<CloudLinkSuggestion[]>([])
const dragDepth = ref(0)

const fileInputRef = ref<HTMLInputElement | null>(null)
const relinkInputRef = ref<HTMLInputElement | null>(null)
const pendingRelinkGame = ref<LibraryGame | null>(null)

const isDraggingFiles = computed(() => dragDepth.value > 0)

const activeAcceptFilter = computed(() =>
  selectedChannel.value === 'all' ? ACCEPT_ROM_FILES : getSystemAcceptFilter(selectedChannel.value),
)

const relinkAcceptFilter = computed(() =>
  pendingRelinkGame.value
    ? getSystemAcceptFilter(pendingRelinkGame.value.systemId)
    : ACCEPT_ROM_FILES,
)

const channelGames = computed(() => {
  if (selectedChannel.value === 'all') return games.value
  return games.value.filter((game) => game.systemId === selectedChannel.value)
})

const favoriteCount = computed(() => channelGames.value.filter((game) => game.favorite).length)

const filteredGames = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return channelGames.value.filter((game) => {
    if (onlyFavorites.value && !game.favorite) return false
    if (!query) return true
    const system = getSystemDefinition(game.systemId)
    return (
      game.title.toLowerCase().includes(query) ||
      game.fileName.toLowerCase().includes(query) ||
      system.name.toLowerCase().includes(query) ||
      system.shortName.toLowerCase().includes(query)
    )
  })
})

const lastPlayedGame = computed(
  () => games.value.find((game) => game.lastPlayedAt !== null) ?? null,
)

const lastPlayedCover = computed(() => {
  const g = lastPlayedGame.value
  if (!g) return null
  if (g.coverUrl) return g.coverUrl
  return buildLibretroBoxartCandidates(g.systemId, g.fileName, g.title)[0] ?? g.fallbackCoverUrl
})

const supportedSystemsLabel = computed(() => SYSTEMS.map((s) => s.shortName).join(' · '))

const openSettings = (tab: HubSettingsTab = 'cloud') => {
  settingsTab.value = tab
  settingsDialogOpen.value = true
}

const openImportPicker = () => {
  fileInputRef.value?.click()
}

const handleImportFiles = async (files: File[], forcedSystemId?: SystemId) => {
  feedbackMessage.value = ''
  importErrors.value = []

  const effectiveForced =
    forcedSystemId ??
    (selectedChannel.value === 'arcade'
      ? 'arcade'
      : selectedChannel.value === 'amiga' &&
          files.every((f) => /\.(zip|chd|iso|cue)$/i.test(f.name.trim()))
        ? 'amiga'
        : selectedChannel.value === 'dos' &&
            files.every((f) => f.name.toLowerCase().endsWith('.zip'))
          ? 'dos'
          : undefined)

  const result = await importFiles(files, effectiveForced)

  const ambiguousFiles: File[] = []
  const hardErrors: Array<{ fileName: string; message: string }> = []
  for (const err of result.errors) {
    const matchedZip =
      !effectiveForced &&
      err.fileName.toLowerCase().endsWith('.zip') &&
      err.message.includes('Format non reconnu')
        ? files.find((f) => f.name === err.fileName)
        : undefined
    if (matchedZip) {
      ambiguousFiles.push(matchedZip)
    } else {
      hardErrors.push(err)
    }
  }

  if (ambiguousFiles.length > 0) {
    pendingAmbiguousZips.value = [...pendingAmbiguousZips.value, ...ambiguousFiles]
  }
  if (result.linkSuggestions.length > 0) {
    pendingLinkSuggestions.value = [...pendingLinkSuggestions.value, ...result.linkSuggestions]
  }
  importErrors.value = hardErrors

  if (result.imported.length > 0) {
    const firstImported = result.imported[0]
    feedbackMessage.value =
      result.imported.length === 1
        ? `« ${firstImported?.title} » ajouté sur cet appareil.`
        : `${result.imported.length} jeux ajoutés sur cet appareil.`

    if (
      firstImported &&
      selectedChannel.value !== 'all' &&
      selectedChannel.value !== firstImported.systemId
    ) {
      selectedChannel.value = firstImported.systemId
    }
  }
}

const resolveAmbiguousZip = async (file: File, systemId: SystemId) => {
  pendingAmbiguousZips.value = pendingAmbiguousZips.value.filter((f) => f !== file)
  await handleImportFiles([file], systemId)
}

const dismissAmbiguousZip = (file: File) => {
  pendingAmbiguousZips.value = pendingAmbiguousZips.value.filter((f) => f !== file)
}

const handleAcceptLinkSuggestion = async (suggestion: CloudLinkSuggestion) => {
  pendingLinkSuggestions.value = pendingLinkSuggestions.value.filter(
    (s) => s.localGame.gameHash !== suggestion.localGame.gameHash,
  )
  await linkGameToCloudEntry(suggestion.localGame.gameHash, suggestion.candidate.gameHash)
  feedbackMessage.value = `« ${suggestion.candidate.title} » lié à tes sauvegardes cloud existantes.`
}

const handleDismissLinkSuggestion = async (suggestion: CloudLinkSuggestion) => {
  pendingLinkSuggestions.value = pendingLinkSuggestions.value.filter(
    (s) => s.localGame.gameHash !== suggestion.localGame.gameHash,
  )
  await confirmKeepSeparate(suggestion.localGame.gameHash)
}

const handleFileInputChange = (event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.length) return
  const files = Array.from(input.files)
  input.value = ''
  void handleImportFiles(files)
}

const handleRequestRelinkRom = async (game: LibraryGame) => {
  pendingRelinkGame.value = game
  await nextTick()
  relinkInputRef.value?.click()
}

const handleRelinkFileChange = async (event: Event) => {
  const input = event.target
  const target = pendingRelinkGame.value
  if (!(input instanceof HTMLInputElement) || !input.files?.length || !target) return

  const file = input.files[0]
  input.value = ''
  pendingRelinkGame.value = null
  if (!file) return

  feedbackMessage.value = ''
  importErrors.value = []

  try {
    const { game: imported } = await relinkCloudGame(target, file)
    await navigateTo(`/play/${imported.gameHash}`)
  } catch (error) {
    importErrors.value = [
      {
        fileName: file.name,
        message: error instanceof Error ? error.message : 'Impossible de charger cette ROM.',
      },
    ]
  }
}

const openEditGame = (game: LibraryGame) => {
  editingGame.value = game
  editDialogOpen.value = true
}

const handleSaveGameDetails = async (
  gameHash: string,
  details: {
    title: string
    description: string
    coverUrl: string
    releaseYear?: number
    genres?: string[]
    saveKey?: string
    dosExecutable?: string
    dosAutoexec?: string
    dosMountCdrom?: boolean
    dosCycles?: DosCyclesPreset
  },
) => {
  const { saveKey, ...metadataDetails } = details
  await updateGameDetails(gameHash, metadataDetails)
  if (saveKey !== undefined) {
    if (saveKey) {
      await linkGameToCloudEntry(gameHash, saveKey)
    } else {
      await unlinkGameFromCloudEntry(gameHash)
    }
  }
  feedbackMessage.value = `Fiche de « ${details.title} » mise à jour.`
}

const handleRemoveGame = async (
  gameHash: string,
  deleteSaves: boolean,
  removeFromCloud = false,
) => {
  await removeGame(gameHash, deleteSaves, removeFromCloud)
  if (
    selectedChannel.value !== 'all' &&
    !games.value.some((g) => g.systemId === selectedChannel.value)
  ) {
    selectedChannel.value = 'all'
  }
}

const handleDragEnter = (event: DragEvent) => {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  dragDepth.value += 1
}

const handleDragOver = (event: DragEvent) => {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
}

const handleDragLeave = (event: DragEvent) => {
  if (!event.dataTransfer?.types.includes('Files')) return
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

const handleDrop = (event: DragEvent) => {
  event.preventDefault()
  dragDepth.value = 0
  const dropped = event.dataTransfer?.files
  if (!dropped?.length) return
  void handleImportFiles(Array.from(dropped))
}

watch(selectedChannel, () => {
  onlyFavorites.value = false
})

onMounted(async () => {
  await Promise.all([refreshLibrary(), refreshSession()])
  if (authenticated.value) {
    await syncCloudLibrary()
  }
})
</script>

<template>
  <div
    class="hub-page relative flex min-h-dvh flex-col"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <!-- Global drag-and-drop overlay (visible only while dragging files) -->
    <div
      v-if="isDraggingFiles"
      class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-dark/85 p-6 backdrop-blur-sm"
    >
      <div
        class="flex max-w-md flex-col items-center rounded-2xl border-2 border-dashed border-neon-cyan/80 bg-dark-surface/90 px-8 py-10 text-center shadow-2xl"
      >
        <span class="text-3xl" aria-hidden="true">🕹️</span>
        <p class="mt-3 font-pixel text-xs text-neon-cyan">Relâche tes ROMs ou archives ici</p>
        <p class="mt-2 text-sm text-slate-300">
          Import 100 % local dans ton navigateur · détection automatique du système
        </p>
      </div>
    </div>

    <!-- Hidden ROM pickers -->
    <input
      ref="fileInputRef"
      type="file"
      multiple
      :accept="activeAcceptFilter"
      class="sr-only"
      aria-label="Sélectionner des fichiers de jeux"
      @change="handleFileInputChange"
    />
    <input
      ref="relinkInputRef"
      type="file"
      :accept="relinkAcceptFilter"
      class="sr-only"
      aria-label="Charger la ROM locale pour le jeu sélectionné"
      @change="handleRelinkFileChange"
    />

    <!-- Compact single-row sticky top bar -->
    <header
      class="sticky top-0 z-30 border-b border-white/10 bg-[#080c17]/85 backdrop-blur-md"
      style="padding-top: env(safe-area-inset-top, 0px);"
    >
      <div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-5">
        <div class="flex shrink-0 items-center gap-2.5">
          <span
            class="flex h-8 w-8 items-center justify-center rounded-lg border border-neon-cyan/40 bg-dark-surface text-base"
            aria-hidden="true"
          >
            🕹️
          </span>
          <h1 class="font-pixel text-xs tracking-wide text-neon-cyan sm:text-sm">Games Lab</h1>
        </div>

        <!-- Inline desktop search -->
        <div v-if="games.length > 0" class="hidden max-w-xs flex-1 sm:block">
          <label class="sr-only" for="hub-search-desktop">Rechercher un jeu ou une console</label>
          <input
            id="hub-search-desktop"
            v-model="searchQuery"
            type="search"
            placeholder="Rechercher un jeu, une console…"
            class="w-full rounded-lg border border-white/10 bg-dark-surface/85 px-3 py-1.5 text-sm text-white placeholder:text-slate-400 focus:border-neon-cyan"
          />
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="retro-btn-primary px-3 py-1.5 text-xs sm:px-3.5 sm:text-sm"
            :disabled="isImporting"
            aria-label="Ajouter un jeu"
            @click="openImportPicker"
          >
            {{ isImporting ? 'Import…' : '+ Ajouter' }}
          </button>

          <button
            type="button"
            class="retro-btn-secondary relative px-2.5 py-1.5 text-sm"
            aria-label="Paramètres, Cloud, BIOS et Aide"
            title="Paramètres, Sync Cloud, BIOS & Aide"
            @click="openSettings('cloud')"
          >
            <span aria-hidden="true">⚙</span>
            <span
              v-if="authenticated"
              class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 space-y-5 px-3 py-5 sm:px-5 sm:py-6">
      <!-- Feedback banner -->
      <div
        v-if="feedbackMessage"
        role="status"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-100"
      >
        <span>{{ feedbackMessage }}</span>
        <button
          type="button"
          class="min-h-0 text-xs text-emerald-200 underline"
          @click="feedbackMessage = ''"
        >
          Fermer
        </button>
      </div>

      <!-- Cross-device save linking suggestion (e.g. different ZIP on PC vs mobile) -->
      <div
        v-for="suggestion in pendingLinkSuggestions"
        :key="suggestion.localGame.gameHash"
        role="region"
        aria-label="Proposition de liaison des sauvegardes cloud"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-100"
      >
        <p>
          « <span class="font-semibold text-white">{{ suggestion.localGame.title }}</span> » correspond-il à ta fiche cloud «
          <span class="font-semibold text-white">{{ suggestion.candidate.title }}</span> »
          <template v-if="suggestion.candidate.cloudSaveSlots?.length">
            ({{ suggestion.candidate.cloudSaveSlots.length }} save{{ suggestion.candidate.cloudSaveSlots.length > 1 ? 's' : '' }})
          </template>
          ?
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="retro-btn-primary px-3 py-1.5 text-xs"
            @click="handleAcceptLinkSuggestion(suggestion)"
          >
            🔗 Lier les sauvegardes
          </button>
          <button
            type="button"
            class="retro-btn-secondary px-3 py-1.5 text-xs"
            @click="handleDismissLinkSuggestion(suggestion)"
          >
            Garder séparé
          </button>
        </div>
      </div>

      <!-- Ambiguous ZIP quick-chooser (e.g. Arcade FBNeo .zip) -->
      <div
        v-for="zipFile in pendingAmbiguousZips"
        :key="zipFile.name"
        role="region"
        aria-label="Choisir le système pour l'archive ZIP"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neon-cyan/40 bg-dark-surface/90 px-4 py-3 text-sm"
      >
        <p class="text-slate-200">
          Archive <span class="font-mono text-neon-cyan">{{ zipFile.name }}</span> : pour quel système l'importer ?
        </p>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1 text-xs"
            @click="resolveAmbiguousZip(zipFile, 'arcade')"
          >
            Arcade / Neo Geo
          </button>
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1 text-xs"
            @click="resolveAmbiguousZip(zipFile, 'dos')"
          >
            MS-DOS
          </button>
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1 text-xs"
            @click="resolveAmbiguousZip(zipFile, 'amiga')"
          >
            Amiga
          </button>
          <button
            type="button"
            class="px-2 py-1 text-xs text-slate-400 hover:text-white"
            @click="dismissAmbiguousZip(zipFile)"
          >
            Annuler
          </button>
        </div>
      </div>

      <!-- Import errors -->
      <div
        v-if="importErrors.length > 0"
        role="alert"
        class="space-y-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-100"
      >
        <p class="font-semibold text-rose-200">Certains fichiers n'ont pas pu être importés :</p>
        <ul class="list-disc pl-5">
          <li v-for="err in importErrors" :key="err.fileName">
            <span class="font-medium">{{ err.fileName }}</span> : {{ err.message }}
          </li>
        </ul>
      </div>

      <!-- Loading -->
      <div
        v-if="isLoading && games.length === 0"
        class="py-20 text-center text-sm text-slate-400"
      >
        Chargement de ta bibliothèque…
      </div>

      <!-- Library populated -->
      <template v-else-if="games.length > 0">
        <!-- Compact Quick Resume bar -->
        <section
          v-if="lastPlayedGame && !searchQuery && !onlyFavorites && selectedChannel === 'all'"
          aria-label="Reprendre la dernière partie"
          class="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-dark-surface/85 p-3 backdrop-blur-sm sm:px-4"
        >
          <div class="flex min-w-0 items-center gap-3">
            <div
              class="relative h-14 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-dark"
            >
              <img
                v-if="lastPlayedCover"
                :src="lastPlayedCover"
                :alt="`Jaquette de ${lastPlayedGame.title}`"
                class="h-full w-full object-contain p-0.5"
              />
              <div
                v-else
                class="flex h-full w-full items-center justify-center font-pixel text-[9px] text-neon-cyan"
                aria-hidden="true"
              >
                {{ getSystemDefinition(lastPlayedGame.systemId).shortName }}
              </div>
            </div>

            <div class="min-w-0">
              <p class="text-xs text-slate-400">
                Reprendre · {{ getSystemDefinition(lastPlayedGame.systemId).name }}
              </p>
              <h2 class="truncate text-base font-semibold text-white">
                {{ lastPlayedGame.title }}
              </h2>
            </div>
          </div>

          <button
            v-if="lastPlayedGame.romAvailable === false"
            type="button"
            class="retro-btn-primary shrink-0 px-3.5 py-2 text-xs sm:text-sm"
            @click="handleRequestRelinkRom(lastPlayedGame)"
          >
            ☁ Charger ROM
          </button>
          <NuxtLink
            v-else
            :to="`/play/${lastPlayedGame.gameHash}`"
            class="retro-btn-primary shrink-0 px-4 py-2 text-xs no-underline sm:text-sm"
          >
            ▶ Reprendre
          </NuxtLink>
        </section>

        <!-- Mobile search field -->
        <div class="sm:hidden">
          <label class="sr-only" for="hub-search-mobile">Rechercher un jeu ou une console</label>
          <input
            id="hub-search-mobile"
            v-model="searchQuery"
            type="search"
            placeholder="Rechercher un jeu, une console…"
            class="w-full rounded-xl border border-white/10 bg-dark-surface/85 px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:border-neon-cyan"
          />
        </div>

        <!-- Compact active-console filter bar + Favorites pill -->
        <div class="flex items-center justify-between gap-2">
          <ConsoleShelf v-model:channel="selectedChannel" :games="games" />

          <button
            v-if="favoriteCount > 0 || onlyFavorites"
            type="button"
            class="shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
            :class="
              onlyFavorites
                ? 'border-neon-magenta bg-neon-magenta/20 text-pink-100'
                : 'border-white/15 bg-dark-surface/80 text-slate-300 hover:border-white/30 hover:text-white'
            "
            :aria-pressed="onlyFavorites"
            @click="onlyFavorites = !onlyFavorites"
          >
            ★ Favoris ({{ favoriteCount }})
          </button>
        </div>

        <p v-if="isSyncingHistory" class="text-xs text-slate-400">
          Synchronisation de l'historique cloud…
        </p>

        <!-- Clean poster grid -->
        <div
          v-if="filteredGames.length > 0"
          class="grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5"
        >
          <LibraryGameCard
            v-for="game in filteredGames"
            :key="game.gameHash"
            :game="game"
            @toggle-favorite="toggleFavorite"
            @edit="openEditGame"
            @remove="handleRemoveGame"
            @request-rom="handleRequestRelinkRom"
          />
        </div>

        <!-- Empty search / filter state -->
        <div
          v-else
          class="rounded-2xl border border-white/10 bg-dark-surface/65 p-10 text-center text-sm text-slate-300"
        >
          <p>Aucun jeu ne correspond à cette recherche.</p>
          <button
            type="button"
            class="retro-btn-secondary mt-3 text-xs"
            @click="
              () => {
                searchQuery = ''
                onlyFavorites = false
                selectedChannel = 'all'
              }
            "
          >
            Tout afficher
          </button>
        </div>
      </template>

      <!-- Focused empty library state -->
      <section
        v-else
        class="mx-auto flex max-w-xl flex-col items-center justify-center rounded-2xl border border-white/10 bg-dark-surface/75 px-6 py-12 text-center backdrop-blur-sm sm:my-8 sm:py-16"
      >
        <div
          class="flex h-16 w-16 items-center justify-center rounded-2xl border border-neon-cyan/40 bg-dark text-3xl"
          aria-hidden="true"
        >
          🕹️
        </div>

        <h2 class="mt-5 font-pixel text-xs leading-relaxed text-white sm:text-sm">
          Charge tes propres jeux
        </h2>

        <p class="mt-2.5 max-w-md text-sm leading-relaxed text-slate-300">
          Glisse une ROM ou une archive MS-DOS ici. Tes fichiers restent 100 % locaux dans ton navigateur — aucune ROM n'est envoyée sur le serveur.
        </p>

        <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            class="retro-btn-primary px-5 py-2.5 text-sm"
            :disabled="isImporting"
            @click="openImportPicker"
          >
            {{ isImporting ? 'Import en cours…' : '+ Charger un jeu' }}
          </button>

          <button
            v-if="configured && !authenticated"
            type="button"
            class="retro-btn-secondary px-4 py-2.5 text-sm"
            @click="openSettings('cloud')"
          >
            Se connecter au cloud
          </button>

          <span
            v-else-if="authenticated"
            class="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200"
          >
            <span class="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            Cloud synchronisé
          </span>
        </div>

        <p class="mt-8 font-mono text-[11px] leading-relaxed text-slate-500">
          17 systèmes : {{ supportedSystemsLabel }}
        </p>
      </section>
    </main>

    <AppFooter
      @open-help="openSettings('help')"
      @open-cloud-sync="openSettings('cloud')"
    />

    <HubSettingsDialog
      v-model:open="settingsDialogOpen"
      v-model:tab="settingsTab"
      :storage="storageInfo"
      :local-games-count="localGames.length"
    />

    <EditGameDialog
      v-model:open="editDialogOpen"
      :game="editingGame"
      :cloud-link-options="cloudHistory"
      @save="handleSaveGameDetails"
    />
  </div>
</template>
