<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { SaveSlotId, SlotSyncSummary } from '~/types/emulator'
import { formatBytes } from '~/utils/game-hash'

const open = defineModel<boolean>('open', { default: false })

const props = defineProps<{
  gameTitle: string
  isDos: boolean
  cloudConfigured: boolean
  cloudAuthenticated: boolean
  slots: SlotSyncSummary[]
  busySlot: SaveSlotId | null
  statusMessage: string
  errorMessage: string
}>()

const emit = defineEmits<{
  saveSlot: [slot: SaveSlotId]
  loadSlot: [slot: SaveSlotId]
  exportSlot: [slot: SaveSlotId]
  importSlot: [slot: SaveSlotId, file: File]
  pushCloud: [slot: SaveSlotId, force: boolean]
  pullCloud: [slot: SaveSlotId]
  deleteSlot: [slot: SaveSlotId]
  openCloudAuth: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const pendingImportSlot = ref<SaveSlotId | null>(null)
const titleId = useId()

const SLOT_LABELS: Record<SaveSlotId, string> = {
  sram: 'Sauvegarde en jeu (SRAM)',
  dos: 'Sauvegarde disque MS-DOS',
  autosave: 'Autosave',
  'slot-1': 'Slot rapide 1',
  'slot-2': 'Slot rapide 2',
  'slot-3': 'Slot rapide 3',
}

const syncBadge = (summary: SlotSyncSummary) => {
  if (!summary.local && !summary.cloud) {
    return { text: 'Vide', cls: 'border-slate-700 text-slate-400' }
  }
  switch (summary.status) {
    case 'in-sync':
      return {
        text: 'Cloud synchronisé',
        cls: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300',
      }
    case 'local-only':
      return { text: 'Local seul', cls: 'border-slate-600 bg-slate-800/80 text-slate-300' }
    case 'cloud-only':
      return {
        text: 'Disponible sur le cloud',
        cls: 'border-neon-cyan/50 bg-neon-cyan/15 text-neon-cyan',
      }
    case 'local-ahead':
      return {
        text: 'Modifié localement',
        cls: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
      }
    case 'cloud-ahead':
      return { text: 'Cloud plus récent', cls: 'border-neon-cyan/60 bg-neon-cyan/20 text-cyan-100' }
    case 'conflict':
      return { text: 'Conflit PC / Mobile', cls: 'border-rose-400/70 bg-rose-500/20 text-rose-200' }
  }
}

const formatTimestamp = (iso?: string) => {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

const triggerImport = (slot: SaveSlotId) => {
  pendingImportSlot.value = slot
  fileInputRef.value?.click()
}

const handleImportChange = (event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0] || !pendingImportSlot.value) return
  const file = input.files[0]
  const slot = pendingImportSlot.value
  input.value = ''
  pendingImportSlot.value = null
  emit('importSlot', slot, file)
}

const closeDialog = () => {
  dialogRef.value?.close()
}

const handleClose = () => {
  const dialog = dialogRef.value
  if (dialog) dialog.returnValue = ''
  open.value = false
}

const isOutside = (event: PointerEvent, dialog: HTMLDialogElement) => {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

let pressedOutside = false
const onPointerDown = (event: PointerEvent) => {
  if (!dialogRef.value) return
  pressedOutside = isOutside(event, dialogRef.value)
}
const onPointerUp = (event: PointerEvent) => {
  if (!dialogRef.value) return
  if (pressedOutside && isOutside(event, dialogRef.value)) dialogRef.value.close()
  pressedOutside = false
}

watch(open, (isOpen) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (isOpen && !dialog.open) {
    dialog.showModal()
  } else if (!isOpen && dialog.open) {
    dialog.close()
  }
})

onMounted(() => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
  }
})

onBeforeUnmount(() => {
  const dialog = dialogRef.value
  if (!dialog) return
  dialog.removeEventListener('pointerdown', onPointerDown)
  dialog.removeEventListener('pointerup', onPointerUp)
})
</script>

<template>
  <dialog
    ref="dialogRef"
    v-bind="{ closedby: 'any' }"
    :aria-labelledby="titleId"
    class="saves-dialog m-auto max-h-[88dvh] w-[min(94vw,36rem)] overflow-y-auto rounded-2xl border border-neon-cyan/40 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/80"
    @close="handleClose"
  >
    <input
      ref="fileInputRef"
      type="file"
      accept=".sav,.srm,.state,.jdsave,application/octet-stream"
      class="sr-only"
      aria-label="Importer un fichier de sauvegarde"
      @change="handleImportChange"
    />

    <div class="p-5 sm:p-6">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 :id="titleId" class="font-pixel text-sm text-neon-cyan">Sauvegardes</h1>
          <p class="mt-1 text-sm text-slate-300">{{ props.gameTitle }}</p>
        </div>
        <button
          type="button"
          aria-label="Fermer le panneau sauvegardes"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-sm"
          @click="closeDialog"
        >
          ✕
        </button>
      </div>

      <!-- Cloud status banner -->
      <div class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/80 bg-dark/80 px-3.5 py-2.5 text-xs">
        <div class="flex items-center gap-2">
          <span
            class="h-2.5 w-2.5 rounded-full"
            :class="props.cloudAuthenticated ? 'bg-emerald-400' : 'bg-amber-400'"
            aria-hidden="true"
          />
          <span class="text-slate-200">
            {{
              props.cloudAuthenticated
                ? 'Sync Cloud déverrouillée — PC ↔ Smartphone actif'
                : props.cloudConfigured
                  ? 'Mode local uniquement — déverrouille le cloud pour synchroniser'
                  : 'Mode local uniquement (cloud non configuré)'
            }}
          </span>
        </div>

        <button
          v-if="!props.cloudAuthenticated"
          type="button"
          class="font-semibold text-neon-cyan underline"
          @click="emit('openCloudAuth')"
        >
          Déverrouiller
        </button>
      </div>

      <p
        v-if="props.isDos"
        class="mt-3 rounded-lg border border-neon-cyan/30 bg-neon-cyan/10 px-3 py-2 text-xs text-cyan-100"
      >
        Astuce MS-DOS : sauvegarde d'abord dans le menu interne du jeu, puis Games Lab synchronise automatiquement les fichiers du disque C:.
      </p>
      <p
        v-else
        class="mt-3 rounded-lg border border-neon-cyan/25 bg-neon-cyan/10 px-3 py-2 text-xs text-cyan-100"
      >
        Autosave actif : ta partie est capturée automatiquement toutes les 2 min, en arrière-plan et en quittant (avec repli SRAM en sécurité). Utilise ↺ pour redémarrer depuis l'écran titre.
      </p>

      <p
        v-if="props.statusMessage"
        role="status"
        class="mt-3 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100"
      >
        {{ props.statusMessage }}
      </p>

      <p
        v-if="props.errorMessage"
        role="alert"
        class="mt-3 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-100"
      >
        {{ props.errorMessage }}
      </p>

      <!-- Slots list -->
      <div class="mt-4 space-y-3">
        <article
          v-for="summary in props.slots"
          :key="summary.slot"
          class="rounded-xl border border-slate-700/80 bg-dark/80 p-3.5"
        >
          <div class="flex items-start gap-3">
            <img
              v-if="summary.local?.thumbnailDataUrl"
              :src="summary.local.thumbnailDataUrl"
              :alt="`Aperçu ${SLOT_LABELS[summary.slot]}`"
              class="h-14 w-20 shrink-0 rounded-lg border border-slate-600 object-cover"
            />

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold text-white">{{ SLOT_LABELS[summary.slot] }}</h2>
                <span
                  class="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                  :class="syncBadge(summary).cls"
                >
                  {{ syncBadge(summary).text }}
                </span>
              </div>

              <p class="mt-1 font-mono text-xs text-slate-400">
                <template v-if="summary.local">
                  Local : {{ formatBytes(summary.local.sizeBytes) }} · {{ formatTimestamp(summary.local.updatedAt) }}
                </template>
                <template v-else>Aucune sauvegarde locale</template>
                <template v-if="summary.cloud">
                  <br />
                  Cloud : {{ formatBytes(summary.cloud.size) }} · {{ formatTimestamp(summary.cloud.updatedAt) }}
                </template>
              </p>
            </div>
          </div>

          <div class="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              class="retro-btn-primary px-3 py-1.5 text-xs"
              :disabled="props.busySlot === summary.slot"
              @click="emit('saveSlot', summary.slot)"
            >
              💾 Sauver
            </button>

            <button
              v-if="summary.local && summary.slot !== 'sram' && summary.slot !== 'dos'"
              type="button"
              class="retro-btn-secondary px-3 py-1.5 text-xs"
              :disabled="props.busySlot === summary.slot"
              @click="emit('loadSlot', summary.slot)"
            >
              ▶ Charger
            </button>

            <button
              v-if="summary.local"
              type="button"
              class="retro-btn-secondary px-2.5 py-1.5 text-xs"
              :disabled="props.busySlot === summary.slot"
              @click="emit('exportSlot', summary.slot)"
            >
              ⬇ Export
            </button>

            <button
              type="button"
              class="retro-btn-secondary px-2.5 py-1.5 text-xs"
              :disabled="props.busySlot === summary.slot"
              @click="triggerImport(summary.slot)"
            >
              ⬆ Import
            </button>

            <template v-if="props.cloudAuthenticated">
              <button
                v-if="summary.local && summary.status !== 'in-sync'"
                type="button"
                class="retro-btn-secondary border-neon-cyan/50 px-2.5 py-1.5 text-xs text-neon-cyan"
                :disabled="props.busySlot === summary.slot"
                @click="emit('pushCloud', summary.slot, summary.status === 'conflict')"
              >
                {{ summary.status === 'conflict' ? '☁ Forcer envoi' : '☁ Envoyer' }}
              </button>

              <button
                v-if="summary.cloud && (summary.status === 'cloud-only' || summary.status === 'cloud-ahead' || summary.status === 'conflict')"
                type="button"
                class="retro-btn-secondary border-neon-magenta/50 px-2.5 py-1.5 text-xs text-pink-200"
                :disabled="props.busySlot === summary.slot"
                @click="emit('pullCloud', summary.slot)"
              >
                ☁ Récupérer
              </button>
            </template>

            <button
              v-if="summary.local"
              type="button"
              class="retro-btn-secondary border-rose-500/40 px-2.5 py-1.5 text-xs text-rose-300"
              :disabled="props.busySlot === summary.slot"
              @click="emit('deleteSlot', summary.slot)"
            >
              Supprimer
            </button>
          </div>
        </article>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.saves-dialog:not([open]) {
  display: none;
}
</style>
