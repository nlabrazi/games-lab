<script setup lang="ts">
import { computed } from 'vue'
import { SYSTEMS } from '~/data/systems'
import type { LibraryGame, SystemId } from '~/types/emulator'

const props = defineProps<{
  games: LibraryGame[]
}>()

const selectedFilter = defineModel<SystemId | 'all' | 'favorites'>('filter', { default: 'all' })
const searchQuery = defineModel<string>('search', { default: '' })

const countsBySystem = computed(() => {
  const map = new Map<SystemId, number>()
  for (const game of props.games) {
    map.set(game.systemId, (map.get(game.systemId) ?? 0) + 1)
  }
  return map
})

const favoriteCount = computed(() => props.games.filter((g) => g.favorite).length)

const visibleSystems = computed(() =>
  SYSTEMS.filter((system) => (countsBySystem.value.get(system.id) ?? 0) > 0),
)
</script>

<template>
  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filtrer par console">
      <button
        type="button"
        role="tab"
        :aria-selected="selectedFilter === 'all'"
        class="rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors"
        :class="
          selectedFilter === 'all'
            ? 'border-neon-cyan bg-neon-cyan/15 text-neon-cyan'
            : 'border-slate-700 bg-dark-surface/80 text-slate-300 hover:border-slate-500'
        "
        @click="selectedFilter = 'all'"
      >
        Tous ({{ props.games.length }})
      </button>

      <button
        v-if="favoriteCount > 0 || selectedFilter === 'favorites'"
        type="button"
        role="tab"
        :aria-selected="selectedFilter === 'favorites'"
        class="rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors"
        :class="
          selectedFilter === 'favorites'
            ? 'border-neon-magenta bg-neon-magenta/15 text-pink-200'
            : 'border-slate-700 bg-dark-surface/80 text-slate-300 hover:border-slate-500'
        "
        @click="selectedFilter = 'favorites'"
      >
        ★ Favoris ({{ favoriteCount }})
      </button>

      <button
        v-for="system in visibleSystems"
        :key="system.id"
        type="button"
        role="tab"
        :aria-selected="selectedFilter === system.id"
        class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors"
        :class="
          selectedFilter === system.id
            ? 'border-neon-cyan bg-neon-cyan/15 text-white'
            : 'border-slate-700 bg-dark-surface/80 text-slate-300 hover:border-slate-500'
        "
        @click="selectedFilter = system.id"
      >
        <span
          class="h-2 w-2 rounded-full"
          :style="{ backgroundColor: system.accentColor }"
          aria-hidden="true"
        />
        <span>{{ system.shortName }}</span>
        <span class="text-xs text-slate-400">({{ countsBySystem.get(system.id) }})</span>
      </button>
    </div>

    <div class="w-full sm:w-64">
      <label class="sr-only" for="library-search-input">Rechercher un jeu</label>
      <input
        id="library-search-input"
        v-model="searchQuery"
        type="search"
        placeholder="Rechercher un jeu..."
        class="w-full rounded-xl border border-slate-700 bg-dark-surface/90 px-3.5 py-2 text-sm text-white placeholder:text-slate-400 focus:border-neon-cyan"
      />
    </div>
  </div>
</template>
