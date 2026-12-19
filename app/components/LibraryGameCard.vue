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
  remove: [gameHash: string, deleteSaves: boolean]
}>()

const system = computed(() => getSystemDefinition(props.game.systemId))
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

const confirmRemove = (deleteSaves: boolean) => {
  emit('remove', props.game.gameHash, deleteSaves)
  confirmingDelete.value = false
}
</script>

<template>
  <article
    class="game-tile retro-surface group relative flex flex-col overflow-hidden rounded-2xl transition-all hover:-translate-y-0.5 hover:border-neon-cyan/60 hover:shadow-xl hover:shadow-neon-cyan/10"
  >
    <!-- Cover / Boxart media area -->
    <div
      class="cover-stage relative aspect-[16/10] w-full overflow-hidden border-b border-slate-700/60"
      :style="{
        background: `radial-gradient(circle at 30% 20%, ${system.accentColor}30, rgba(9, 13, 26, 0.96) 72%)`,
      }"
    >
      <!-- Generated retro cartridge fallback (visible while loading or when no boxart matches) -->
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
        :class="imageLoaded ? 'opacity-100' : 'opacity-0'"
        @load="handleCoverLoad"
        @error="handleCoverError"
      />

      <!-- Top-left system badge -->
      <span
        class="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center rounded-md border px-2 py-1 font-pixel text-[10px] leading-none backdrop-blur-md"
        :style="{
          borderColor: `${system.accentColor}99`,
          backgroundColor: 'rgba(9, 13, 26, 0.82)',
          color: system.accentColor,
        }"
      >
        {{ system.shortName }}
      </span>

      <!-- Top-right favorite toggle (elevated above stretched link) -->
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
        <NuxtLink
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
      <div v-else class="flex-1" />

      <p class="mt-3 font-mono text-xs text-slate-400">
        {{ formatBytes(props.game.sizeBytes) }} · {{ formattedLastPlayed }}
      </p>

      <!-- Two-step delete confirmation -->
      <div
        v-if="confirmingDelete"
        class="tile-action mt-3 space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3"
      >
        <p class="text-xs font-medium text-rose-200">Retirer ce jeu de l'appareil ?</p>
        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            class="retro-btn-secondary px-2.5 py-1 text-xs"
            @click="confirmingDelete = false"
          >
            Annuler
          </button>
          <button
            type="button"
            class="retro-btn-secondary border-rose-400/50 px-2.5 py-1 text-xs text-rose-200"
            @click="confirmRemove(false)"
          >
            ROM seule
          </button>
          <button
            type="button"
            class="retro-btn-secondary border-rose-500 bg-rose-500/20 px-2.5 py-1 text-xs text-rose-100"
            @click="confirmRemove(true)"
          >
            ROM + saves
          </button>
        </div>
      </div>

      <!-- Footer actions -->
      <footer v-else class="mt-3 flex items-center gap-2 border-t border-slate-700/50 pt-3">
        <span
          class="pointer-events-none inline-flex flex-1 items-center gap-1.5 text-sm font-semibold text-neon-cyan"
          aria-hidden="true"
        >
          ▶ Jouer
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
          title="Supprimer de l'appareil"
          aria-label="Supprimer le jeu de l'appareil"
          @click.stop="confirmingDelete = true"
        >
          🗑
        </button>
      </footer>
    </div>
  </article>
</template>

<style scoped>
.game-tile:has(a.card-link) {
  position: relative;
}

.game-tile a.card-link::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
}

.game-tile a.card-link:focus-visible {
  outline: none;
}

.game-tile:has(a.card-link:focus-visible) {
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
