<script setup lang="ts">
import { computed, ref } from 'vue'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame } from '~/types/emulator'
import { formatBytes } from '~/utils/game-hash'

const props = defineProps<{
  game: LibraryGame
}>()

const emit = defineEmits<{
  toggleFavorite: [gameHash: string]
  rename: [gameHash: string, title: string]
  remove: [gameHash: string, deleteSaves: boolean]
}>()

const system = computed(() => getSystemDefinition(props.game.systemId))
const isEditing = ref(false)
const draftTitle = ref('')
const confirmingDelete = ref(false)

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

const startRename = () => {
  draftTitle.value = props.game.title
  isEditing.value = true
  confirmingDelete.value = false
}

const commitRename = () => {
  const next = draftTitle.value.trim()
  if (next && next !== props.game.title) {
    emit('rename', props.game.gameHash, next)
  }
  isEditing.value = false
}

const confirmRemove = (deleteSaves: boolean) => {
  emit('remove', props.game.gameHash, deleteSaves)
  confirmingDelete.value = false
}
</script>

<template>
  <article
    class="retro-surface group relative flex flex-col justify-between overflow-hidden rounded-2xl transition-colors hover:border-neon-cyan/50"
  >
    <div
      class="h-1.5 w-full"
      :style="{ backgroundColor: system.accentColor }"
      aria-hidden="true"
    />

    <div class="flex flex-1 flex-col p-4">
      <div class="flex items-start justify-between gap-2">
        <span
          class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-pixel text-[10px] leading-none"
          :style="{
            borderColor: `${system.accentColor}80`,
            backgroundColor: `${system.accentColor}1a`,
            color: system.accentColor,
          }"
        >
          {{ system.shortName }}
        </span>

        <button
          type="button"
          class="rounded-lg px-2 py-1 text-base leading-none transition-colors hover:bg-white/10"
          :class="props.game.favorite ? 'text-neon-magenta' : 'text-slate-500 hover:text-slate-200'"
          :aria-label="props.game.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'"
          :aria-pressed="props.game.favorite"
          @click="emit('toggleFavorite', props.game.gameHash)"
        >
          {{ props.game.favorite ? '★' : '☆' }}
        </button>
      </div>

      <div class="mt-3 flex-1">
        <form v-if="isEditing" class="flex gap-1.5" @submit.prevent="commitRename">
          <label class="sr-only" :for="`rename-${props.game.gameHash}`">Nouveau titre</label>
          <input
            :id="`rename-${props.game.gameHash}`"
            v-model="draftTitle"
            type="text"
            maxlength="120"
            class="min-w-0 flex-1 rounded-lg border border-neon-cyan bg-dark px-2.5 py-1 text-sm text-white"
          />
          <button type="submit" class="retro-btn-primary px-2.5 py-1 text-xs">OK</button>
          <button
            type="button"
            class="retro-btn-secondary px-2 py-1 text-xs"
            @click="isEditing = false"
          >
            ✕
          </button>
        </form>

        <h3 v-else class="text-base font-semibold leading-snug text-white">
          {{ props.game.title }}
        </h3>

        <p class="mt-1.5 font-mono text-xs text-slate-400">
          {{ formatBytes(props.game.sizeBytes) }} · {{ formattedLastPlayed }}
        </p>
      </div>

      <div v-if="confirmingDelete" class="mt-4 space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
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

      <div v-else class="mt-4 flex items-center gap-2">
        <NuxtLink
          :to="`/play/${props.game.gameHash}`"
          class="retro-btn-primary flex-1 text-sm no-underline"
        >
          ▶ Jouer
        </NuxtLink>
        <button
          type="button"
          class="retro-btn-secondary px-2.5 text-sm"
          title="Renommer"
          aria-label="Renommer le jeu"
          @click="startRename"
        >
          ✎
        </button>
        <button
          type="button"
          class="retro-btn-secondary px-2.5 text-sm text-rose-300 hover:border-rose-400"
          title="Supprimer de l'appareil"
          aria-label="Supprimer le jeu de l'appareil"
          @click="confirmingDelete = true"
        >
          🗑
        </button>
      </div>
    </div>
  </article>
</template>
