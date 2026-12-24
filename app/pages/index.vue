<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useLibrary } from '~/composables/useLibrary'
import {
  CHANNEL_IDS,
  getChannelTheme,
  getSystemAcceptFilter,
  getSystemDefinition,
} from '~/data/systems'
import type {
  ChannelId,
  DosCyclesPreset,
  LibraryGame,
  LocalBiosRecord,
  SystemId,
} from '~/types/emulator'
import {
  deleteBiosFile,
  importBiosFile,
  listBiosForSystem,
  listServerBiosForSystem,
  type ServerBiosSummary,
} from '~/utils/bios-storage'
import { formatBytes } from '~/utils/game-hash'

const {
  games,
  localGames,
  isLoading,
  isImporting,
  isSyncingHistory,
  storageInfo,
  refreshLibrary,
  syncCloudLibrary,
  importFiles,
  relinkCloudGame,
  toggleFavorite,
  updateGameDetails,
  removeGame,
} = useLibrary()

const { configured, authenticated, refreshSession } = useCloudAuth()

const selectedChannel = ref<ChannelId>('all')
const onlyFavorites = ref(false)
const searchQuery = ref('')
const cloudDialogOpen = ref(false)
const helpDialogOpen = ref(false)
const editingGame = ref<LibraryGame | null>(null)
const editDialogOpen = ref(false)
const feedbackMessage = ref('')
const relinkMismatchGame = ref<LibraryGame | null>(null)
const importErrors = ref<Array<{ fileName: string; message: string }>>([])

const fileInputRef = ref<HTMLInputElement | null>(null)
const relinkInputRef = ref<HTMLInputElement | null>(null)
const biosInputRef = ref<HTMLInputElement | null>(null)
const pendingRelinkGame = ref<LibraryGame | null>(null)
const activeSystemBios = ref<LocalBiosRecord[]>([])
const activeServerBios = ref<ServerBiosSummary[]>([])

const activeServerOnlyBios = computed(() => {
  const localNames = new Set(activeSystemBios.value.map((b) => b.fileName))
  return activeServerBios.value.filter((b) => !localNames.has(b.fileName))
})

const refreshActiveBios = async () => {
  if (import.meta.server || !activeSystemDef.value) {
    activeSystemBios.value = []
    activeServerBios.value = []
    return
  }
  const sysId = activeSystemDef.value.id
  const [localList, serverList] = await Promise.all([
    activeSystemDef.value.biosSpec ? listBiosForSystem(sysId).catch(() => []) : Promise.resolve([]),
    authenticated.value ? listServerBiosForSystem(sysId).catch(() => []) : Promise.resolve([]),
  ])
  activeSystemBios.value = localList
  activeServerBios.value = serverList
}

const handleImportBiosChange = async (event: Event) => {
  const input = event.target
  const sys = activeSystemDef.value
  if (!(input instanceof HTMLInputElement) || !input.files?.length || !sys?.biosSpec) return
  const files = Array.from(input.files)
  input.value = ''
  feedbackMessage.value = ''
  importErrors.value = []

  for (const file of files) {
    try {
      const saved = await importBiosFile(sys.id, file)
      feedbackMessage.value = `BIOS local « ${saved.fileName} » enregistré sur cet appareil (${sys.shortName}).`
    } catch (error) {
      importErrors.value.push({
        fileName: file.name,
        message: error instanceof Error ? error.message : "Impossible d'importer ce BIOS.",
      })
    }
  }
  await refreshActiveBios()
}

const handleDeleteBios = async (fileName: string) => {
  const sys = activeSystemDef.value
  if (!sys) return
  await deleteBiosFile(sys.id, fileName)
  await refreshActiveBios()
  feedbackMessage.value = `BIOS local « ${fileName} » retiré de cet appareil.`
}

const activeTheme = computed(() => getChannelTheme(selectedChannel.value))

const activeSystemDef = computed(() =>
  selectedChannel.value === 'all' ? null : getSystemDefinition(selectedChannel.value),
)

const activeAcceptFilter = computed(() => getSystemAcceptFilter(selectedChannel.value))

const relinkAcceptFilter = computed(() =>
  pendingRelinkGame.value
    ? getSystemAcceptFilter(pendingRelinkGame.value.systemId)
    : activeAcceptFilter.value,
)

const roomStyle = computed(() => ({
  '--room-accent': activeTheme.value.accentColor,
  '--room-ambient': activeTheme.value.ambientHex,
  '--room-glow': activeTheme.value.glowHex,
}))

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
  () => channelGames.value.find((game) => game.lastPlayedAt !== null) ?? null,
)

const cloudOnlyCount = computed(
  () => channelGames.value.filter((game) => game.romAvailable === false).length,
)

const stepChannel = (delta: -1 | 1) => {
  const idx = CHANNEL_IDS.indexOf(selectedChannel.value)
  const next = (idx + delta + CHANNEL_IDS.length) % CHANNEL_IDS.length
  const nextId = CHANNEL_IDS[next]
  if (nextId) {
    selectedChannel.value = nextId
  }
}

const openImportPicker = () => {
  fileInputRef.value?.click()
}

const handleImportFiles = async (files: File[], forcedSystemId?: SystemId) => {
  feedbackMessage.value = ''
  relinkMismatchGame.value = null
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
  if (result.imported.length > 0) {
    const firstImported = result.imported[0]
    feedbackMessage.value =
      result.imported.length === 1
        ? `« ${firstImported?.title} » ajouté sur cet appareil.`
        : `${result.imported.length} jeux ajoutés sur cet appareil.`

    // If user is currently tuned to a different specific console, zap directly to the imported console
    if (
      firstImported &&
      selectedChannel.value !== 'all' &&
      selectedChannel.value !== firstImported.systemId
    ) {
      selectedChannel.value = firstImported.systemId
    }
  }
  importErrors.value = result.errors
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
  relinkMismatchGame.value = null
  importErrors.value = []

  try {
    const { game: imported, exactHashMatch } = await relinkCloudGame(target, file)
    if (exactHashMatch) {
      await navigateTo(`/play/${imported.gameHash}`)
      return
    }
    relinkMismatchGame.value = imported
    feedbackMessage.value = `« ${imported.title} » chargé, mais son empreinte diffère de la fiche cloud d'origine (les sauvegardes cloud restent liées à l'autre révision de ROM).`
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
    dosExecutable?: string
    dosAutoexec?: string
    dosMountCdrom?: boolean
    dosCycles?: DosCyclesPreset
  },
) => {
  await updateGameDetails(gameHash, details)
  feedbackMessage.value = `Fiche de « ${details.title} » mise à jour.`
}

const handleRemoveGame = async (
  gameHash: string,
  deleteSaves: boolean,
  removeFromCloud = false,
) => {
  await removeGame(gameHash, deleteSaves, removeFromCloud)
}

watch(selectedChannel, () => {
  onlyFavorites.value = false
  void refreshActiveBios()
})

watch(authenticated, () => {
  void refreshActiveBios()
})

onMounted(async () => {
  await Promise.all([refreshLibrary(), refreshSession()])
  if (authenticated.value) {
    await syncCloudLibrary()
  }
  await refreshActiveBios()
})
</script>

<template>
  <div class="lounge-page relative flex min-h-dvh flex-col" :style="roomStyle">
    <!-- Dynamic living-room atmospheric background tied to the selected console -->
    <div
      class="lounge-room-bg pointer-events-none fixed inset-0 -z-10 transition-all duration-500"
      aria-hidden="true"
    />

    <!-- Universal hidden ROM picker (supports auto-detection + filtered console extensions) -->
    <input
      ref="fileInputRef"
      type="file"
      multiple
      :accept="activeAcceptFilter"
      class="sr-only"
      aria-label="Sélectionner des fichiers de jeux"
      @change="handleFileInputChange"
    />

    <!-- Dedicated hidden ROM picker when relinking a cloud-history game -->
    <input
      ref="relinkInputRef"
      type="file"
      :accept="relinkAcceptFilter"
      class="sr-only"
      aria-label="Charger la ROM locale pour le jeu sélectionné"
      @change="handleRelinkFileChange"
    />

    <!-- Slim top navigation bar -->
    <header
      class="sticky top-0 z-30 border-b border-white/10 bg-dark/85 backdrop-blur-md"
      style="padding-top: env(safe-area-inset-top, 0px);"
    >
      <div class="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <div class="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-dark-card text-lg shadow-md transition-colors duration-300 sm:h-10 sm:w-10 sm:text-xl"
            :style="{
              borderColor: `${activeTheme.accentColor}88`,
              boxShadow: `0 0 18px ${activeTheme.accentColor}26`,
            }"
            aria-hidden="true"
          >
            🕹️
          </span>
          <div class="min-w-0">
            <h1
              class="truncate font-pixel text-xs tracking-wide transition-colors duration-300 sm:text-base"
              :style="{
                color: activeTheme.accentColor,
                textShadow: `0 0 14px ${activeTheme.accentColor}66`,
              }"
            >
              Games Lab
            </h1>
            <p class="hidden text-xs text-slate-400 sm:block">
              Salon rétro BYOR · Consoles &amp; MS-DOS
            </p>
          </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1.5 text-xs sm:px-3.5 sm:py-2 sm:text-sm"
            aria-label="Ouvrir l'aide, les contrôles et la FAQ"
            @click="helpDialogOpen = true"
          >
            ? <span class="hidden sm:inline">Aide</span>
          </button>

          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1.5 text-xs sm:px-3.5 sm:py-2 sm:text-sm"
            @click="cloudDialogOpen = true"
          >
            <span
              class="h-2.5 w-2.5 rounded-full"
              :class="
                authenticated
                  ? 'bg-emerald-400 shadow-sm shadow-emerald-400'
                  : configured
                    ? 'bg-amber-400'
                    : 'bg-slate-500'
              "
              aria-hidden="true"
            />
            <span>{{ authenticated ? 'Cloud actif' : 'Sync Cloud' }}</span>
          </button>

          <button
            type="button"
            class="retro-btn-primary px-2.5 py-1.5 text-xs sm:px-3.5 sm:py-2 sm:text-sm"
            :disabled="isImporting"
            aria-label="Charger un jeu"
            @click="openImportPicker"
          >
            {{ isImporting ? 'Import…' : '+' }}
            <span class="hidden sm:inline">{{ isImporting ? '' : 'Charger un jeu' }}</span>
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 space-y-5 px-3 py-5 sm:px-4 sm:py-6">
      <!-- Feedback & error banners -->
      <div
        v-if="feedbackMessage"
        role="status"
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-100"
      >
        <span>{{ feedbackMessage }}</span>
        <div class="flex items-center gap-3">
          <NuxtLink
            v-if="relinkMismatchGame"
            :to="`/play/${relinkMismatchGame.gameHash}`"
            class="rounded-lg border border-emerald-300/60 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-white no-underline hover:bg-emerald-500/35"
          >
            ▶ Lancer quand même
          </NuxtLink>
          <button
            type="button"
            class="text-xs text-emerald-200 underline"
            @click="
              () => {
                feedbackMessage = ''
                relinkMismatchGame = null
              }
            "
          >
            Fermer
          </button>
        </div>
      </div>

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

      <!-- Console Channel Shelf -->
      <ConsoleShelf v-model:channel="selectedChannel" :games="games" />

      <!-- Old-school CRT Television Stage -->
      <RetroTvStage
        :theme="activeTheme"
        :authenticated="authenticated"
        :total-channel-games="channelGames.length"
        :favorite-count="favoriteCount"
        :only-favorites="onlyFavorites"
        :search-query="searchQuery"
        @prev-channel="stepChannel(-1)"
        @next-channel="stepChannel(1)"
        @open-cloud-sync="cloudDialogOpen = true"
        @update:only-favorites="onlyFavorites = $event"
        @update:search-query="searchQuery = $event"
        @drop-files="handleImportFiles"
      >
        <!-- BIOS bar: shows local OPFS BIOS + private server BIOS (when authenticated) + fallback hint -->
        <div
          v-if="activeSystemDef && (activeSystemDef.biosSpec || activeServerOnlyBios.length > 0)"
          class="mb-5 flex flex-col gap-2.5 rounded-xl border border-slate-700/70 bg-dark/65 px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <input
            v-if="activeSystemDef.biosSpec"
            ref="biosInputRef"
            type="file"
            multiple
            :accept="activeSystemDef.biosSpec.accept"
            class="sr-only"
            :aria-label="`Importer un fichier ${activeSystemDef.biosSpec.label}`"
            @change="handleImportBiosChange"
          />
          <div class="min-w-0 space-y-1">
            <p class="font-semibold text-slate-100">
              🧩 {{ activeSystemDef.biosSpec?.label ?? `BIOS ${activeSystemDef.name} (serveur privé)` }}
              <span v-if="activeSystemBios.length > 0" class="ml-1.5 text-emerald-300">
                ({{ activeSystemBios.length }} local)
              </span>
              <span v-if="activeServerOnlyBios.length > 0" class="ml-1.5 text-neon-cyan">
                ({{ activeServerOnlyBios.length }} cloud privé)
              </span>
            </p>
            <p class="text-slate-400">
              <template v-if="activeServerOnlyBios.length > 0">
                BIOS privés du serveur actifs automatiquement sur cet appareil (les fichiers locaux OPFS restent prioritaires).
              </template>
              <template v-else-if="activeSystemDef.biosSpec">
                {{ activeSystemDef.biosSpec.hint }}
              </template>
            </p>
            <div
              v-if="activeSystemBios.length > 0 || activeServerOnlyBios.length > 0"
              class="flex flex-wrap gap-1.5 pt-1"
            >
              <span
                v-for="bios in activeSystemBios"
                :key="bios.id"
                class="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-200"
              >
                <span>{{ bios.fileName }}</span>
                <button
                  type="button"
                  class="min-h-0 text-rose-300 hover:text-rose-200"
                  :aria-label="`Supprimer le BIOS ${bios.fileName}`"
                  @click="handleDeleteBios(bios.fileName)"
                >
                  ✕
                </button>
              </span>
              <span
                v-for="bios in activeServerOnlyBios"
                :key="`server:${bios.fileName}`"
                class="inline-flex items-center gap-1 rounded-md border border-neon-cyan/40 bg-neon-cyan/10 px-2 py-0.5 font-mono text-[11px] text-neon-cyan"
                :title="bios.label"
              >
                <span aria-hidden="true">☁️</span>
                <span>{{ bios.fileName }}</span>
              </span>
            </div>
          </div>

          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <button
              v-if="configured && !authenticated"
              type="button"
              class="retro-btn-secondary border-neon-cyan/40 px-3 py-1.5 text-xs text-neon-cyan"
              @click="cloudDialogOpen = true"
            >
              ☁️ Déverrouiller BIOS VPS
            </button>
            <button
              v-if="activeSystemDef.biosSpec"
              type="button"
              class="retro-btn-secondary px-3 py-1.5 text-xs"
              @click="biosInputRef?.click()"
            >
              + Importer BIOS local
            </button>
          </div>
        </div>

        <!-- Quick Resume strip inside the TV when a last-played game exists -->
        <section
          v-if="lastPlayedGame && !searchQuery && !onlyFavorites"
          aria-label="Reprendre la dernière partie"
          class="mb-5 flex flex-col gap-3 rounded-xl border bg-dark/70 p-4 sm:flex-row sm:items-center sm:justify-between"
          :style="{ borderColor: `${activeTheme.accentColor}44` }"
        >
          <div class="min-w-0">
            <p
              class="font-pixel text-[10px]"
              :style="{ color: activeTheme.accentColor }"
            >
              Reprendre la partie
            </p>
            <h3 class="mt-1 truncate text-lg font-bold text-white">{{ lastPlayedGame.title }}</h3>
            <p class="mt-0.5 text-xs text-slate-300">
              {{ getSystemDefinition(lastPlayedGame.systemId).name }}
              <template v-if="lastPlayedGame.sizeBytes > 0">
                · {{ formatBytes(lastPlayedGame.sizeBytes) }}
              </template>
              <template v-if="lastPlayedGame.romAvailable === false">
                · ☁ Historique cloud (ROM locale à charger)
              </template>
            </p>
          </div>

          <button
            v-if="lastPlayedGame.romAvailable === false"
            type="button"
            class="retro-btn-primary shrink-0 px-4 py-2.5 text-sm"
            @click="handleRequestRelinkRom(lastPlayedGame)"
          >
            📂 Charger la ROM &amp; reprendre
          </button>
          <NuxtLink
            v-else
            :to="`/play/${lastPlayedGame.gameHash}`"
            class="retro-btn-primary shrink-0 px-4 py-2.5 text-sm no-underline"
          >
            ▶ Reprendre maintenant
          </NuxtLink>
        </section>

        <!-- Loading indicator -->
        <div
          v-if="isLoading && games.length === 0"
          class="py-16 text-center text-sm text-slate-400"
        >
          Allumage du tube cathodique…
        </div>

        <!-- Games grid inside the CRT screen -->
        <div v-else-if="filteredGames.length > 0" class="space-y-4">
          <div
            v-if="cloudOnlyCount > 0 || isSyncingHistory"
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-100"
          >
            <span v-if="isSyncingHistory">Synchronisation de ton historique cloud…</span>
            <span v-else>
              ☁ {{ cloudOnlyCount }} jeu{{ cloudOnlyCount > 1 ? 'x' : '' }} issu{{ cloudOnlyCount > 1 ? 's' : '' }}
              de ton historique cloud : clique dessus pour charger la ROM locale et reprendre tes sauvegardes.
            </span>
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <LibraryGameCard
              v-for="game in filteredGames"
              :key="game.gameHash"
              :game="game"
              @toggle-favorite="toggleFavorite"
              @edit="openEditGame"
              @remove="handleRemoveGame"
              @request-rom="handleRequestRelinkRom"
            />

            <!-- Quick cartridge insert tile inside the TV -->
            <button
              type="button"
              class="insert-cartridge-tile flex min-h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-600/70 bg-dark/45 p-5 text-center transition-colors hover:bg-dark/75"
              :style="{ '--tile-accent': activeTheme.accentColor }"
              :disabled="isImporting"
              @click="openImportPicker"
            >
              <ConsoleIcon
                :system-id="activeTheme.id"
                :accent-color="activeTheme.accentColor"
                class="h-11 w-14 text-slate-300"
              />
              <span class="mt-3 font-pixel text-[11px] text-white">
                {{
                  activeSystemDef
                    ? `+ Ajouter un jeu ${activeSystemDef.shortName}`
                    : '+ Ajouter un jeu'
                }}
              </span>
              <span class="mt-1.5 text-xs text-slate-400">
                Glisse ta ROM ou clique pour parcourir ({{
                  activeSystemDef ? activeSystemDef.extensions.join(' / ') : 'tous formats'
                }})
              </span>
            </button>
          </div>
        </div>

        <!-- Empty search / favorites match -->
        <div
          v-else-if="channelGames.length > 0"
          class="rounded-xl border border-slate-700/70 bg-dark/60 p-8 text-center text-sm text-slate-300"
        >
          <p>Aucun jeu ne correspond à ce filtre ou à cette recherche.</p>
          <button
            type="button"
            class="retro-btn-secondary mt-3 text-xs"
            @click="
              () => {
                searchQuery = ''
                onlyFavorites = false
              }
            "
          >
            Réinitialiser les filtres
          </button>
        </div>

        <!-- Inviting CRT Screen: Empty channel or first visit (App-first minimal) -->
        <div
          v-else
          class="flex flex-col items-center justify-center px-2 py-10 text-center sm:py-14"
        >
          <div
            class="flex h-24 w-32 items-center justify-center rounded-2xl border bg-dark/75 p-3 shadow-lg"
            :style="{
              borderColor: `${activeTheme.accentColor}55`,
              boxShadow: `0 0 36px -8px ${activeTheme.accentColor}66`,
            }"
          >
            <ConsoleIcon
              :system-id="activeTheme.id"
              :accent-color="activeTheme.accentColor"
              class="h-16 w-24"
            />
          </div>

          <h3 class="mt-5 font-pixel text-xs leading-relaxed text-white sm:text-sm">
            {{
              activeSystemDef
                ? `Prêt pour ${activeSystemDef.name}`
                : 'Charge tes propres jeux (BYOR)'
            }}
          </h3>

          <p class="mt-2.5 max-w-md text-sm leading-relaxed text-slate-300">
            <template v-if="activeSystemDef">
              Glisse ou sélectionne {{ activeSystemDef.id === 'dos' ? 'une archive' : 'une ROM' }}
              {{ activeSystemDef.name }} ({{ activeSystemDef.extensions.join(', ')
              }}{{ activeSystemDef.extensions.includes('.zip') ? '' : ', .zip' }}), ou connecte-toi pour
              retrouver ton historique.
            </template>
            <template v-else>
              Rejoue à tes classiques rétro directement dans le navigateur. Glisse une ROM sur cet écran — aucun jeu n'est envoyé sur le serveur.
            </template>
          </p>

          <!-- Two clear primary actions inside the CRT -->
          <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              class="retro-btn-primary px-5 py-3 text-sm"
              :disabled="isImporting"
              @click="openImportPicker"
            >
              {{
                isImporting
                  ? 'Import en cours…'
                  : activeSystemDef
                    ? activeSystemDef.id === 'dos'
                      ? '📂 Charger une archive DOS'
                      : `📂 Charger une ROM ${activeSystemDef.shortName}`
                    : '📂 Charger un jeu local'
              }}
            </button>

            <button
              v-if="!authenticated"
              type="button"
              class="retro-btn-secondary px-5 py-3 text-sm"
              @click="cloudDialogOpen = true"
            >
              🔐 Se connecter (Historique &amp; saves)
            </button>

            <span
              v-else
              class="inline-flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
            >
              <span class="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              Connecté · Historique &amp; saves synchronisés
            </span>
          </div>
        </div>
      </RetroTvStage>

      <StorageMeter
        v-if="localGames.length > 0"
        :storage="storageInfo"
        :games-count="localGames.length"
      />
    </main>

    <AppFooter @open-help="helpDialogOpen = true" @open-cloud-sync="cloudDialogOpen = true" />

    <CloudSyncDialog v-model:open="cloudDialogOpen" />
    <HelpFaqDialog v-model:open="helpDialogOpen" />
    <EditGameDialog
      v-model:open="editDialogOpen"
      :game="editingGame"
      @save="handleSaveGameDetails"
    />
  </div>
</template>

<style scoped>
.lounge-room-bg {
  background:
    radial-gradient(
      ellipse 80% 58% at 50% 16%,
      color-mix(in oklab, var(--room-accent) 28%, transparent),
      transparent 68%
    ),
    radial-gradient(
      ellipse 68% 54% at 86% 82%,
      color-mix(in oklab, var(--room-glow) 22%, transparent),
      transparent 66%
    ),
    radial-gradient(
      ellipse 60% 45% at 14% 78%,
      color-mix(in oklab, var(--room-accent) 14%, transparent),
      transparent 65%
    ),
    linear-gradient(
      180deg var(--in-oklab),
      color-mix(in oklab, var(--room-ambient) 56%, transparent) 0%,
      rgba(7, 10, 20, 0.42) 100%
    );
}

.insert-cartridge-tile:hover {
  border-color: var(--tile-accent);
}

.lounge-page :deep(.retro-btn-primary) {
  border-color: color-mix(in oklab, var(--room-accent) 82%, transparent);
  background: linear-gradient(
    135deg var(--in-oklab),
    color-mix(in oklab, var(--room-accent) 26%, transparent),
    color-mix(in oklab, var(--room-glow) 22%, transparent)
  );
}

.lounge-page :deep(.retro-btn-primary:hover:not(:disabled)) {
  border-color: var(--room-accent);
  box-shadow: 0 0 20px color-mix(in oklab, var(--room-accent) 42%, transparent);
}
</style>
