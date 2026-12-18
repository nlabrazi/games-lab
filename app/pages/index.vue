<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useLibrary } from '~/composables/useLibrary'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame, SystemId } from '~/types/emulator'
import { formatBytes } from '~/utils/game-hash'

const {
  games,
  isLoading,
  isImporting,
  storageInfo,
  refreshLibrary,
  importFiles,
  toggleFavorite,
  updateGameDetails,
  removeGame,
} = useLibrary()

const { configured, authenticated, refreshSession } = useCloudAuth()

const selectedFilter = ref<SystemId | 'all' | 'favorites'>('all')
const searchQuery = ref('')
const cloudDialogOpen = ref(false)
const helpDialogOpen = ref(false)
const editingGame = ref<LibraryGame | null>(null)
const editDialogOpen = ref(false)
const feedbackMessage = ref('')
const importErrors = ref<Array<{ fileName: string; message: string }>>([])
const importZoneRef = ref<{ openPicker: () => void } | null>(null)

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
  },
) => {
  await updateGameDetails(gameHash, details)
  feedbackMessage.value = `Fiche de « ${details.title} » mise à jour.`
}

const lastPlayedGame = computed(
  () => games.value.find((game) => game.lastPlayedAt !== null) ?? null,
)

const filteredGames = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return games.value.filter((game) => {
    if (selectedFilter.value === 'favorites' && !game.favorite) return false
    if (
      selectedFilter.value !== 'all' &&
      selectedFilter.value !== 'favorites' &&
      game.systemId !== selectedFilter.value
    ) {
      return false
    }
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

const handleImportFiles = async (files: File[], forcedSystemId?: SystemId) => {
  feedbackMessage.value = ''
  importErrors.value = []

  const result = await importFiles(files, forcedSystemId)
  if (result.imported.length > 0) {
    feedbackMessage.value =
      result.imported.length === 1
        ? `« ${result.imported[0]?.title} » ajouté à cet appareil.`
        : `${result.imported.length} jeux ajoutés à cet appareil.`
  }
  importErrors.value = result.errors
}

onMounted(async () => {
  await Promise.all([refreshLibrary(), refreshSession()])
})
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header
      class="sticky top-0 z-30 border-b border-neon-cyan/20 bg-dark/90 backdrop-blur-md"
      style="padding-top: env(safe-area-inset-top, 0px);"
    >
      <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 items-center justify-center rounded-xl border border-neon-cyan/50 bg-dark-card text-xl shadow-md shadow-neon-cyan/15"
            aria-hidden="true"
          >
            🕹️
          </span>
          <div>
            <h1 class="retro-glow-title font-pixel text-sm tracking-wide text-neon-cyan sm:text-base">
              Games Lab
            </h1>
            <p class="text-xs text-slate-400">Hub rétro-gaming BYOR · Consoles &amp; MS-DOS</p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="retro-btn-secondary text-sm"
            aria-label="Ouvrir l'aide, les contrôles et la FAQ"
            @click="helpDialogOpen = true"
          >
            ? Aide
          </button>

          <button
            type="button"
            class="retro-btn-secondary text-sm"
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
            class="retro-btn-primary text-sm"
            :disabled="isImporting"
            @click="importZoneRef?.openPicker()"
          >
            + Charger un jeu
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">
      <div
        v-if="feedbackMessage"
        role="status"
        class="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-100"
      >
        <span>{{ feedbackMessage }}</span>
        <button
          type="button"
          class="text-xs text-emerald-200 underline"
          @click="feedbackMessage = ''"
        >
          Fermer
        </button>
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

      <section
        v-if="lastPlayedGame"
        aria-label="Reprendre la dernière partie"
        class="retro-surface relative overflow-hidden rounded-2xl border-neon-cyan/40 p-5"
      >
        <div
          class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="font-pixel text-[10px] text-neon-magenta">Reprendre la partie</p>
            <h2 class="mt-1.5 text-xl font-bold text-white">{{ lastPlayedGame.title }}</h2>
            <p class="mt-1 text-sm text-slate-300">
              {{ getSystemDefinition(lastPlayedGame.systemId).name }} ·
              {{ formatBytes(lastPlayedGame.sizeBytes) }}
            </p>
          </div>

          <NuxtLink
            :to="`/play/${lastPlayedGame.gameHash}`"
            class="retro-btn-primary shrink-0 px-5 py-3 text-sm no-underline"
          >
            ▶ Reprendre maintenant
          </NuxtLink>
        </div>
      </section>

      <DropImportZone
        ref="importZoneRef"
        :compact="games.length > 0"
        :is-importing="isImporting"
        @import-files="handleImportFiles"
      />

      <section v-if="games.length > 0" aria-label="Ma bibliothèque locale" class="space-y-4">
        <SystemFilterBar
          v-model:filter="selectedFilter"
          v-model:search="searchQuery"
          :games="games"
        />

        <div
          v-if="filteredGames.length === 0"
          class="retro-surface rounded-2xl p-8 text-center text-sm text-slate-300"
        >
          Aucun jeu ne correspond à ce filtre ou à cette recherche.
        </div>

        <div
          v-else
          class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
        >
          <LibraryGameCard
            v-for="game in filteredGames"
            :key="game.gameHash"
            :game="game"
            @toggle-favorite="toggleFavorite"
            @edit="openEditGame"
            @remove="removeGame"
          />
        </div>
      </section>

      <div v-else-if="isLoading" class="py-12 text-center text-sm text-slate-400">
        Chargement de ta bibliothèque locale...
      </div>

      <StorageMeter :storage="storageInfo" :games-count="games.length" />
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
