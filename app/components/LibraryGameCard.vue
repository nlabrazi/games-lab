<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame } from '~/types/emulator'
import { buildLibretroBoxartCandidates, getMonogram } from '~/utils/cover-art'
import { formatBytes } from '~/utils/game-hash'

const props = defineProps<{
  game: LibraryGame
}>()

const emit = defineEmits<{
  toggleFavorite: [gameHash: string]
  edit: [game: LibraryGame]
  remove: [gameHash: string, deleteSaves: boolean, removeFromCloud?: boolean]
  requestRom: [game: LibraryGame]
}>()

const system = computed(() => getSystemDefinition(props.game.systemId))
const isCloudOnly = computed(() => props.game.romAvailable === false)
const cloudSaveCount = computed(() => props.game.cloudSaveSlots?.length ?? 0)
const confirmingDelete = ref(false)
const candidateIndex = ref(0)
const imageLoaded = ref(false)

const coverCandidates = computed<string[]>(() => {
  const list: string[] = []
  if (props.game.coverUrl) {
    list.push(props.game.coverUrl)
  }
  list.push(
    ...buildLibretroBoxartCandidates(props.game.systemId, props.game.fileName, props.game.title),
  )
  if (props.game.fallbackCoverUrl) {
    list.push(props.game.fallbackCoverUrl)
  }
  return list
})

const activeCoverSrc = computed(() => coverCandidates.value[candidateIndex.value] ?? null)

watch(
  () => [props.game.coverUrl, props.game.title, props.game.systemId, props.game.fileName],
  () => {
    candidateIndex.value = 0
    imageLoaded.value = false
  },
)

const handleCoverLoad = () => {
  imageLoaded.value = true
}

const handleCoverError = () => {
  imageLoaded.value = false
  candidateIndex.value += 1
}

const summaryText = computed(() => props.game.description?.trim() ?? '')

const monogram = computed(() => getMonogram(props.game.title))

const formattedLastPlayed = computed(() => {
  if (!props.game.lastPlayedAt) return 'Jamais lancé'
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(props.game.lastPlayedAt))
  } catch {
    return props.game.lastPlayedAt
  }
})

const confirmRemove = (deleteSaves: boolean, removeFromCloud = false) => {
  emit('remove', props.game.gameHash, deleteSaves, removeFromCloud)
  confirmingDelete.value = false
}
</script>

<template>
  <article
    class="game-tile retro-surface group relative flex flex-col overflow-hidden rounded-2xl transition-all hover:-translate-y-0.5 hover:shadow-xl"
    :class="
      isCloudOnly
        ? 'border-dashed border-sky-400/45 hover:border-sky-300/80'
        : 'hover:border-neon-cyan/60 hover:shadow-neon-cyan/10'
    "
  >
    <!-- Cover / Boxart media area -->
    <div
      class="cover-stage relative aspect-[16/10] w-full overflow-hidden border-b border-slate-700/60"
      :style="{
        background: `radial-gradient(circle at 30% 20%, ${system.accentColor}30, rgba(9, 13, 26, 0.96) 72%)`,
      }"
    >
      <!-- Generated retro cartridge fallback -->
      <div
        v-show="!imageLoaded || !activeCoverSrc"
        class="cover-fallback flex h-full w-full flex-col items-center justify-center p-4 text-center"
        aria-hidden="true"
      >
        <span
          class="font-pixel text-2xl tracking-wider opacity-90 sm:text-3xl"
          :style="{
            color: system.accentColor,
            textShadow: `0 0 18px ${system.accentColor}66`,
          }"
        >
          {{ monogram }}
        </span>
        <span class="mt-2 font-mono text-xs uppercase tracking-widest text-slate-400">
          {{ system.name }}
        </span>
      </div>

      <!-- Real cover image (custom upload/URL or auto Libretro Named_Boxarts) -->
      <img
        v-if="activeCoverSrc"
        :src="activeCoverSrc"
        :alt="`Jaquette de ${props.game.title}`"
        loading="lazy"
        decoding="async"
        class="absolute inset-0 h-full w-full object-contain p-2 transition-opacity duration-200"
        :class="[
          imageLoaded ? 'opacity-100' : 'opacity-0',
          isCloudOnly ? 'brightness-90 saturate-75' : '',
        ]"
        @load="handleCoverLoad"
        @error="handleCoverError"
      />

      <!-- Top-left system + cloud status badges -->
      <div class="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
        <span
          class="inline-flex items-center rounded-md border px-2 py-1 font-pixel text-[10px] leading-none backdrop-blur-md"
          :style="{
            borderColor: `${system.accentColor}99`,
            backgroundColor: 'rgba(9, 13, 26, 0.84)',
            color: system.accentColor,
          }"
        >
          {{ system.shortName }}
        </span>

        <span
          v-if="isCloudOnly"
          class="inline-flex items-center gap-1 rounded-md border border-sky-400/60 bg-dark/85 px-2 py-1 text-[11px] font-medium leading-none text-sky-200 backdrop-blur-md"
        >
          ☁ ROM à charger
        </span>
        <span
          v-else-if="cloudSaveCount > 0"
          class="inline-flex items-center gap-1 rounded-md border border-emerald-400/50 bg-dark/85 px-2 py-1 text-[11px] font-medium leading-none text-emerald-200 backdrop-blur-md"
          :title="`${cloudSaveCount} sauvegarde(s) synchronisée(s) sur le cloud`"
        >
          ☁ {{ cloudSaveCount }} save{{ cloudSaveCount > 1 ? 's' : '' }}
        </span>
      </div>

      <!-- Top-right favorite toggle -->
      <button
        type="button"
        class="tile-action absolute top-2 right-2 flex h-9 w-9 items-center justify-center rounded-full border border-slate-700/80 bg-dark/80 text-base leading-none backdrop-blur-md transition-colors hover:border-neon-magenta/60"
        :class="props.game.favorite ? 'text-neon-magenta' : 'text-slate-400 hover:text-white'"
        :aria-label="props.game.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'"
        :aria-pressed="props.game.favorite"
        @click.stop="emit('toggleFavorite', props.game.gameHash)"
      >
        {{ props.game.favorite ? '★' : '☆' }}
      </button>
    </div>

    <!-- Tile body -->
    <div class="flex flex-1 flex-col p-4">
      <h3 class="text-base font-semibold leading-snug text-white">
        <button
          v-if="isCloudOnly"
          type="button"
          class="card-link text-left text-white group-hover:text-sky-300"
          @click="emit('requestRom', props.game)"
        >
          {{ props.game.title }}
        </button>
        <NuxtLink
          v-else
          :to="`/play/${props.game.gameHash}`"
          class="card-link text-white no-underline group-hover:text-neon-cyan"
        >
          {{ props.game.title }}
        </NuxtLink>
      </h3>

      <p
        v-if="summaryText"
        class="mt-1.5 line-clamp-3 flex-1 text-sm leading-relaxed text-slate-300"
      >
        {{ summaryText }}
      </p>
      <p
        v-else-if="isCloudOnly"
        class="mt-1.5 flex-1 text-xs leading-relaxed text-sky-200/80"
      >
        Présent dans ton historique cloud{{ cloudSaveCount > 0 ? ` (${cloudSaveCount} save${cloudSaveCount > 1 ? 's' : ''})` : '' }}. Sélectionne le fichier local pour jouer.
      </p>
      <div v-else class="flex-1" />

      <p class="mt-3 font-mono text-xs text-slate-400">
        <template v-if="props.game.sizeBytes > 0">
          {{ formatBytes(props.game.sizeBytes) }} ·
        </template>
        {{ formattedLastPlayed }}
      </p>

      <!-- Two-step delete confirmation -->
      <div
        v-if="confirmingDelete"
        class="tile-action mt-3 space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3"
      >
        <p class="text-xs font-medium text-rose-200">
          {{ isCloudOnly ? "Retirer ce jeu de ton historique cloud ?" : "Retirer ce jeu de l'appareil ?" }}
        </p>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1 text-xs"
            @click="confirmingDelete = false"
          >
            Annuler
          </button>
          <template v-if="isCloudOnly">
            <button
              type="button"
              class="retro-btn-secondary border-rose-500 bg-rose-500/20 px-2.5 py-1 text-xs text-rose-100"
              @click="confirmRemove(false, true)"
            >
              Retirer l'historique
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              class="retro-btn-secondary border-rose-400/50 px-2.5 py-1 text-xs text-rose-200"
              @click="confirmRemove(false, false)"
            >
              ROM seule
            </button>
            <button
              type="button"
              class="retro-btn-secondary border-rose-500 bg-rose-500/20 px-2.5 py-1 text-xs text-rose-100"
              @click="confirmRemove(true, false)"
            >
              ROM + saves
            </button>
          </template>
        </div>
      </div>

      <!-- Footer actions -->
      <footer v-else class="mt-3 flex items-center gap-2 border-t border-slate-700/50 pt-3">
        <span
          class="pointer-events-none inline-flex flex-1 items-center gap-1.5 text-sm font-semibold"
          :class="isCloudOnly ? 'text-sky-300' : 'text-neon-cyan'"
          aria-hidden="true"
        >
          {{ isCloudOnly ? '📂 Charger la ROM' : '▶ Jouer' }}
        </span>

        <button
          type="button"
          class="tile-action retro-btn-secondary px-2.5 py-1 text-xs"
          title="Modifier la fiche et la jaquette"
          aria-label="Modifier la fiche du jeu"
          @click.stop="emit('edit', props.game)"
        >
          ✎ Fiche
        </button>

        <button
          type="button"
          class="tile-action retro-btn-secondary px-2.5 py-1 text-xs text-rose-300 hover:border-rose-400"
          :title="isCloudOnly ? 'Retirer de l’historique cloud' : 'Supprimer de l’appareil'"
          :aria-label="
            isCloudOnly ? 'Retirer le jeu de l’historique cloud' : 'Supprimer le jeu de l\'appareil'
          "
          @click.stop="confirmingDelete = true"
        >
          🗑
        </button>
      </footer>
    </div>
  </article>
</template>

<style scoped>
.game-tile:has(.card-link) {
  position: relative;
}

.game-tile .card-link::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
}

.game-tile .card-link:focus-visible {
  outline: none;
}

.game-tile:has(.card-link:focus-visible) {
  outline: 2px solid var(--accent-cyan);
  outline-offset: 2px;
}

.tile-action {
  position: relative;
  z-index: 2;
}

.cover-fallback {
  background-image:
    linear-gradient(rgba(0, 255, 245, 0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(0, 255, 245, 0.06) 1px, transparent 1px);
  background-size: 20px 20px;
}
</style>
