<script setup lang="ts">
import { ref } from 'vue'
import { ACCEPT_ROM_FILES, SYSTEMS } from '~/data/systems'
import type { SystemId } from '~/types/emulator'

const props = withDefaults(
  defineProps<{
    compact?: boolean
    isImporting?: boolean
  }>(),
  {
    compact: false,
    isImporting: false,
  },
)

const emit = defineEmits<{
  importFiles: [files: File[], forcedSystemId?: SystemId]
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
const forcedSystemId = ref<SystemId | ''>('')

const openPicker = () => {
  fileInputRef.value?.click()
}

const handleInputChange = (event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.length) return
  const files = Array.from(input.files)
  input.value = ''
  emit('importFiles', files, forcedSystemId.value || undefined)
}

const handleDrop = (event: DragEvent) => {
  isDragging.value = false
  const dropped = event.dataTransfer?.files
  if (!dropped?.length) return
  emit('importFiles', Array.from(dropped), forcedSystemId.value || undefined)
}

defineExpose({ openPicker })
</script>

<template>
  <section
    class="retro-surface rounded-2xl transition-colors"
    :class="[
      isDragging ? 'border-neon-cyan bg-dark-elevated/90' : '',
      props.compact ? 'p-4' : 'p-6 sm:p-8',
    ]"
    @dragover.prevent="isDragging = true"
    @dragleave.prevent="isDragging = false"
    @drop.prevent="handleDrop"
  >
    <input
      ref="fileInputRef"
      type="file"
      multiple
      :accept="ACCEPT_ROM_FILES"
      class="sr-only"
      aria-label="Sélectionner des fichiers de jeux"
      @change="handleInputChange"
    />

    <div
      class="flex flex-col gap-4"
      :class="props.compact ? 'sm:flex-row sm:items-center sm:justify-between' : 'items-center text-center'"
    >
      <div :class="props.compact ? 'min-w-0' : 'max-w-xl'">
        <h2
          class="font-pixel text-neon-cyan"
          :class="props.compact ? 'text-xs' : 'text-sm sm:text-base'"
        >
          {{ props.compact ? 'Ajouter des jeux sur cet appareil' : 'Charge tes propres jeux (BYOR)' }}
        </h2>
        <p class="mt-2 text-sm text-slate-300">
          {{
            props.compact
              ? 'Dépose tes ROMs, archives .zip (consoles ou MS-DOS) ou .jsdos : tout reste sur cet appareil.'
              : 'Sélectionne tes ROMs consoles, tes archives .zip MS-DOS brutes ou tes bundles .jsdos depuis ton smartphone ou ton PC. Tout est conservé localement dans le navigateur — aucun jeu n’est envoyé sur le serveur.'
          }}
        </p>

        <div
          v-if="!props.compact"
          class="mt-4 flex flex-wrap justify-center gap-1.5"
          aria-label="Systèmes supportés"
        >
          <span
            v-for="system in SYSTEMS"
            :key="system.id"
            class="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-dark/80 px-2.5 py-1 text-xs text-slate-200"
          >
            <span
              class="h-2 w-2 rounded-full"
              :style="{ backgroundColor: system.accentColor }"
              aria-hidden="true"
            />
            <span class="font-medium">{{ system.shortName }}</span>
            <span class="font-mono text-[11px] text-slate-400">
              {{ system.extensions.join(' / ') }}
            </span>
          </span>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-center gap-2.5">
        <label class="sr-only" for="forced-system-select">Forcer le système</label>
        <select
          id="forced-system-select"
          v-model="forcedSystemId"
          class="rounded-xl border border-slate-600/70 bg-dark px-3 py-2 text-sm text-slate-200"
          title="Détection automatique par extension par défaut"
        >
          <option value="">Détection auto</option>
          <option v-for="system in SYSTEMS" :key="system.id" :value="system.id">
            {{ system.name }}
          </option>
        </select>

        <button
          type="button"
          class="retro-btn-primary text-sm"
          :disabled="props.isImporting"
          @click="openPicker"
        >
          <span>{{ props.isImporting ? 'Import en cours...' : '+ Charger des fichiers' }}</span>
        </button>
      </div>
    </div>
  </section>
</template>
