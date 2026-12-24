<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { fetchGameInfoFromApi } from '~/composables/useLibrary'
import type { DosCyclesPreset, LibraryGame } from '~/types/emulator'
import { resizeImageFileToDataUrl } from '~/utils/cover-art'
import { DEFAULT_DOS_CYCLES, DOS_CYCLES_PRESETS, DOS_PROMPT_SENTINEL } from '~/utils/dos-zip'

const open = defineModel<boolean>('open', { default: false })

const props = defineProps<{
  game: LibraryGame | null
}>()

const emit = defineEmits<{
  save: [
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
  ]
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const coverFileInputRef = ref<HTMLInputElement | null>(null)
const titleId = useId()
const titleInputId = useId()
const descInputId = useId()
const coverInputId = useId()
const exeSelectId = useId()
const cyclesSelectId = useId()
const autoexecInputId = useId()
const cdromCheckboxId = useId()

const draftTitle = ref('')
const draftDescription = ref('')
const draftCoverUrl = ref('')
const draftDosExecutable = ref('')
const draftDosAutoexec = ref('')
const draftDosMountCdrom = ref(false)
const draftDosCycles = ref<DosCyclesPreset>(DEFAULT_DOS_CYCLES)
const uploadError = ref('')
const isLookingUpInfo = ref(false)
const lookupFeedback = ref('')

const hydrateForm = (game: LibraryGame | null) => {
  if (!game) return
  draftTitle.value = game.title
  draftDescription.value = game.description ?? ''
  draftCoverUrl.value = game.coverUrl ?? ''
  draftDosExecutable.value = game.dosExecutable ?? ''
  draftDosAutoexec.value = game.dosAutoexec ?? ''
  draftDosMountCdrom.value = Boolean(game.dosMountCdrom)
  draftDosCycles.value = game.dosCycles ?? DEFAULT_DOS_CYCLES
  uploadError.value = ''
  lookupFeedback.value = ''
}

const handleLookupDescription = async () => {
  if (!props.game || !draftTitle.value.trim() || isLookingUpInfo.value) return
  isLookingUpInfo.value = true
  lookupFeedback.value = ''
  try {
    const info = await fetchGameInfoFromApi(draftTitle.value.trim(), props.game.systemId)
    if (info.found && info.description) {
      draftDescription.value = info.description
      if (!draftCoverUrl.value && info.thumbnailUrl) {
        draftCoverUrl.value = info.thumbnailUrl
      }
      lookupFeedback.value = 'Description récupérée depuis Wikipédia.'
    } else {
      lookupFeedback.value = 'Aucune fiche Wikipédia trouvée pour ce titre.'
    }
  } catch {
    lookupFeedback.value = 'Impossible de contacter Wikipédia pour le moment.'
  } finally {
    isLookingUpInfo.value = false
  }
}

const closeDialog = () => {
  dialogRef.value?.close()
}

const handleDialogClose = () => {
  const dialog = dialogRef.value
  if (dialog) dialog.returnValue = ''
  open.value = false
}

const handleCoverUpload = async (event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  const file = input.files[0]
  input.value = ''
  uploadError.value = ''
  try {
    draftCoverUrl.value = await resizeImageFileToDataUrl(file, 480)
  } catch (error) {
    uploadError.value =
      error instanceof Error ? error.message : 'Impossible de charger cette image.'
  }
}

const handleSubmit = () => {
  if (!props.game || !draftTitle.value.trim()) return
  const isDosGame = props.game.systemId === 'dos'
  emit('save', props.game.gameHash, {
    title: draftTitle.value.trim(),
    description: draftDescription.value.trim(),
    coverUrl: draftCoverUrl.value.trim(),
    ...(isDosGame
      ? {
          dosExecutable: draftDosExecutable.value || undefined,
          dosAutoexec: draftDosAutoexec.value.trim(),
          dosMountCdrom: draftDosMountCdrom.value,
          dosCycles:
            draftDosCycles.value !== DEFAULT_DOS_CYCLES || props.game.dosCycles
              ? draftDosCycles.value
              : undefined,
        }
      : {}),
  })
  closeDialog()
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

watch(
  () => [open.value, props.game] as const,
  ([isOpen, currentGame]) => {
    const dialog = dialogRef.value
    if (!dialog) return
    if (isOpen && currentGame) {
      hydrateForm(currentGame)
      if (!dialog.open) dialog.showModal()
    } else if (!isOpen && dialog.open) {
      dialog.close()
    }
  },
)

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
    class="edit-game-dialog m-auto max-h-[90dvh] w-[min(94vw,30rem)] overflow-y-auto rounded-2xl border border-neon-cyan/40 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/80"
    @close="handleDialogClose"
  >
    <div v-if="props.game" class="p-6">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h1 :id="titleId" class="font-pixel text-sm text-neon-cyan">Éditer la fiche</h1>
          <p class="mt-1 font-mono text-xs text-slate-400">{{ props.game.fileName }}</p>
        </div>
        <button
          type="button"
          aria-label="Fermer l'édition de la fiche"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-sm"
          @click="closeDialog"
        >
          ✕
        </button>
      </div>

      <form class="mt-5 space-y-4" @submit.prevent="handleSubmit">
        <div>
          <label :for="titleInputId" class="block text-sm font-medium text-slate-200">
            Titre affiché
          </label>
          <input
            :id="titleInputId"
            v-model="draftTitle"
            type="text"
            maxlength="120"
            required
            autofocus
            class="mt-1.5 w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2.5 text-sm text-white focus:border-neon-cyan"
          />
        </div>

        <div>
          <div class="flex items-center justify-between gap-2">
            <label :for="descInputId" class="block text-sm font-medium text-slate-200">
              Description du jeu
            </label>
            <button
              type="button"
              class="retro-btn-secondary px-2.5 py-1 text-xs text-neon-cyan"
              :disabled="isLookingUpInfo || !draftTitle.trim()"
              @click="handleLookupDescription"
            >
              {{ isLookingUpInfo ? 'Recherche...' : '✨ Wikipédia' }}
            </button>
          </div>
          <textarea
            :id="descInputId"
            v-model="draftDescription"
            rows="3"
            maxlength="320"
            placeholder="Synopsis ou résumé du jeu (rempli automatiquement via Wikipédia si trouvé)..."
            class="mt-1.5 w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-neon-cyan"
          />
          <p v-if="lookupFeedback" class="mt-1 text-xs text-slate-400">
            {{ lookupFeedback }}
          </p>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <label :for="coverInputId" class="block text-sm font-medium text-slate-200">
              Jaquette / Cover
            </label>
            <div class="flex items-center gap-1.5">
              <input
                ref="coverFileInputRef"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                class="sr-only"
                aria-label="Choisir une image de jaquette"
                @change="handleCoverUpload"
              />
              <button
                type="button"
                class="retro-btn-secondary px-2.5 py-1 text-xs"
                @click="coverFileInputRef?.click()"
              >
                🖼 Importer image
              </button>
              <button
                v-if="draftCoverUrl"
                type="button"
                class="retro-btn-secondary px-2.5 py-1 text-xs text-slate-300"
                title="Revenir à la détection automatique Libretro"
                @click="draftCoverUrl = ''"
              >
                Auto
              </button>
            </div>
          </div>

          <input
            :id="coverInputId"
            v-model="draftCoverUrl"
            type="text"
            placeholder="Laisser vide pour la jaquette auto Libretro, ou coller une URL"
            class="w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-neon-cyan"
          />

          <div
            v-if="draftCoverUrl"
            class="flex items-center justify-center rounded-xl border border-slate-700 bg-dark p-2"
          >
            <img
              :src="draftCoverUrl"
              alt="Aperçu de la jaquette"
              class="max-h-36 rounded object-contain"
            />
          </div>

          <p v-if="uploadError" role="alert" class="text-xs text-rose-300">
            {{ uploadError }}
          </p>
        </div>

        <div
          v-if="props.game.systemId === 'dos'"
          class="space-y-3 rounded-xl border border-neon-cyan/25 bg-dark/70 p-3.5"
        >
          <p class="font-pixel text-[10px] text-neon-cyan">Options MS-DOS</p>

          <div>
            <label :for="exeSelectId" class="block text-xs font-medium text-slate-200">
              Exécutable MS-DOS de démarrage
            </label>
            <select
              :id="exeSelectId"
              v-model="draftDosExecutable"
              class="mt-1 w-full rounded-xl border border-slate-600/70 bg-dark px-3 py-2 font-mono text-xs text-neon-cyan focus:border-neon-cyan"
            >
              <option :value="DOS_PROMPT_SENTINEL">Invite MS-DOS (C:\&gt;)</option>
              <option v-for="exe in props.game.dosExecutables ?? []" :key="exe" :value="exe">
                {{ exe }}
              </option>
            </select>
          </div>

          <div>
            <label :for="cyclesSelectId" class="block text-xs font-medium text-slate-200">
              Vitesse CPU DOSBox (réduit la latence tactile sur mobile)
            </label>
            <select
              :id="cyclesSelectId"
              v-model="draftDosCycles"
              class="mt-1 w-full rounded-xl border border-slate-600/70 bg-dark px-3 py-2 text-xs text-slate-100 focus:border-neon-cyan"
            >
              <option v-for="preset in DOS_CYCLES_PRESETS" :key="preset.value" :value="preset.value">
                {{ preset.label }}
              </option>
            </select>
          </div>

          <label
            :for="cdromCheckboxId"
            class="flex cursor-pointer items-center gap-2.5 text-xs text-slate-200"
          >
            <input
              :id="cdromCheckboxId"
              v-model="draftDosMountCdrom"
              type="checkbox"
              class="h-4 w-4 accent-neon-cyan"
            />
            <span>Monter aussi l'archive en lecteur CD-ROM (D:)</span>
          </label>

          <div>
            <label :for="autoexecInputId" class="block text-xs font-medium text-slate-200">
              Commandes [autoexec] perso (prioritaire — utile après INSTALL.EXE)
            </label>
            <textarea
              :id="autoexecInputId"
              v-model="draftDosAutoexec"
              rows="2"
              placeholder="Ex.&#10;cd LORE&#10;LANDS.EXE"
              class="mt-1 w-full rounded-xl border border-slate-600/70 bg-dark px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-neon-cyan"
            />
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="retro-btn-secondary text-sm" @click="closeDialog">
            Annuler
          </button>
          <button type="submit" class="retro-btn-primary text-sm" :disabled="!draftTitle.trim()">
            Enregistrer la fiche
          </button>
        </div>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.edit-game-dialog:not([open]) {
  display: none;
}
</style>
