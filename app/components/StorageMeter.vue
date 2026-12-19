<script setup lang="ts">
import { computed } from 'vue'
import type { StorageUsageEstimate } from '~/types/emulator'
import { formatBytes } from '~/utils/game-hash'

const props = defineProps<{
  storage: StorageUsageEstimate
  gamesCount: number
}>()

const usagePercent = computed(() => {
  if (!props.storage.quotaBytes || props.storage.quotaBytes <= 0) return 0
  return Math.min(100, Math.round((props.storage.usageBytes / props.storage.quotaBytes) * 100))
})
</script>

<template>
  <footer class="retro-surface rounded-2xl p-4 text-xs text-slate-300">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium text-slate-200">Stockage local (OPFS / navigateur)</span>
        <span
          v-if="props.storage.persisted"
          class="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300"
        >
          Persistant
        </span>
      </div>
      <span class="font-mono text-slate-300">
        {{ props.gamesCount }} jeu{{ props.gamesCount > 1 ? 'x' : '' }} ·
        {{ formatBytes(props.storage.libraryBytes) }}
        <template v-if="props.storage.quotaBytes > 0">
          / {{ formatBytes(props.storage.quotaBytes) }}
        </template>
      </span>
    </div>

    <div
      v-if="props.storage.quotaBytes > 0"
      class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-dark"
      role="progressbar"
      :aria-valuenow="usagePercent"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-label="Occupation du stockage navigateur"
    >
      <div
        class="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-magenta transition-all"
        :style="{ width: `${Math.max(usagePercent, props.gamesCount > 0 ? 2 : 0)}%` }"
      />
    </div>
  </footer>
</template>
