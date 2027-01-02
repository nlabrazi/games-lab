<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { searchGameInfoFromApi } from '~/composables/useLibrary'
import type {
  CloudLibraryEntry,
  DosCyclesPreset,
  GameMetadataCandidate,
  LibraryGame,
} from '~/types/emulator'
import { resizeImageFileToDataUrl } from '~/utils/cover-art'
import { DEFAULT_DOS_CYCLES, DOS_CYCLES_PRESETS, DOS_PROMPT_SENTINEL } from '~/utils/dos-zip'

const open = defineModel<boolean>('open', { default: false })

const props = defineProps<{
  game: LibraryGame | null
  cloudLinkOptions?: CloudLibraryEntry[]
}>()

const emit = defineEmits<{
  save: [
    gameHash: string,
    details: {
      title: string
      description: string
      coverUrl: string
      releaseYear?: number
      genres?: string[]
      saveKey?: string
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
const saveLinkSelectId = useId()

const draftTitle = ref('')
const draftDescription = ref('')
const draftCoverUrl = ref('')
const draftReleaseYear = ref<number | undefined>(undefined)
const draftGenres = ref<string[] | undefined>(undefined)
const draftSaveKey = ref('')
const draftDosExecutable = ref('')
const draftDosAutoexec = ref('')
const draftDosMountCdrom = ref(false)
const draftDosCycles = ref<DosCyclesPreset>(DEFAULT_DOS_CYCLES)
const uploadError = ref('')
const isSearchingMetadata = ref(false)
const searchCandidates = ref<GameMetadataCandidate[]>([])
const lookupFeedback = ref('')

const availableLinkOptions = computed(() => {
  if (!props.game || props.game.romAvailable === false) return []
  return (props.cloudLinkOptions ?? []).filter(
    (entry) => entry.systemId === props.game?.systemId && entry.gameHash !== props.game?.gameHash,
  )
})

const hydrateForm = (game: LibraryGame | null) => {
  if (!game) return
  draftTitle.value = game.title
  draftDescription.value = game.description ?? ''
  draftCoverUrl.value = game.coverUrl ?? ''
  draftReleaseYear.value = game.releaseYear
  draftGenres.value = game.genres ? [...game.genres] : undefined
  draftSaveKey.value = game.saveKey ?? ''
  draftDosExecutable.value = game.dosExecutable ?? ''
  draftDosAutoexec.value = game.dosAutoexec ?? ''
  draftDosMountCdrom.value = Boolean(game.dosMountCdrom)
  draftDosCycles.value = game.dosCycles ?? DEFAULT_DOS_CYCLES
  uploadError.value = ''
  searchCandidates.value = []
  lookupFeedback.value = ''
}

const handleSearchMetadata = async () => {
  if (!props.game || !draftTitle.value.trim() || isSearchingMetadata.value) return
  isSearchingMetadata.value = true
  lookupFeedback.value = ''
  searchCandidates.value = []

  try {
    const res = await searchGameInfoFromApi(draftTitle.value.trim(), props.game.systemId, 5)
    if (res.found && res.candidates.length > 0) {
      searchCandidates.value = res.candidates
      const sourceLabel = res.provider === 'igdb' ? 'IGDB' : 'Wikipédia'
      lookupFeedback.value = `${res.candidates.length} résultat${res.candidates.length > 1 ? 's' : ''} trouvé${res.candidates.length > 1 ? 's' : ''} (${sourceLabel}) — clique sur une fiche pour l'appliquer.`
    } else {
      lookupFeedback.value = 'Aucune fiche trouvée pour ce titre. Essaie un titre plus simple.'
    }
  } catch {
    lookupFeedback.value = 'Impossible de contacter le service de métadonnées pour le moment.'
  } finally {
    isSearchingMetadata.value = false
  }
}

const applyCandidate = (candidate: GameMetadataCandidate) => {
  draftTitle.value = candidate.title
  if (candidate.description) {
    draftDescription.value = candidate.description
  }
  if (candidate.coverUrl) {
    draftCoverUrl.value = candidate.coverUrl
  }
  draftReleaseYear.value = candidate.releaseYear ?? draftReleaseYear.value
  draftGenres.value = candidate.genres ?? draftGenres.value
  searchCandidates.value = []
  lookupFeedback.value = `Fiche « ${candidate.title} » appliquée — pense à enregistrer.`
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
  const initialSaveKey = props.game.saveKey ?? ''
  emit('save', props.game.gameHash, {
    title: draftTitle.value.trim(),
    description: draftDescription.value.trim(),
    coverUrl: draftCoverUrl.value.trim(),
    ...(draftReleaseYear.value !== undefined ? { releaseYear: draftReleaseYear.value } : {}),
    ...(draftGenres.value && draftGenres.value.length > 0 ? { genres: draftGenres.value } : {}),
    ...(draftSaveKey.value !== initialSaveKey ? { saveKey: draftSaveKey.value } : {}),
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
    class="edit-game-dialog m-auto max-h-[90dvh] w-[min(94vw,34rem)] overflow-y-auto rounded-2xl border border-neon-cyan/40 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/80"
    @close="handleDialogClose"
  >
    <div v-if="props.game" class="p-6">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 :id="titleId" class="font-pixel text-sm text-neon-cyan">Éditer la fiche</h1>
          <p class="mt-1 truncate font-mono text-xs text-slate-400">{{ props.game.fileName }}</p>
          <div
            v-if="draftReleaseYear || (draftGenres && draftGenres.length > 0)"
            class="mt-2 flex flex-wrap items-center gap-1.5"
          >
            <span
              v-if="draftReleaseYear"
              class="rounded-md border border-slate-600/80 bg-dark px-2 py-0.5 font-mono text-[11px] text-slate-200"
            >
              {{ draftReleaseYear }}
            </span>
            <span
              v-for="genre in draftGenres ?? []"
              :key="genre"
              class="rounded-md border border-neon-cyan/30 bg-neon-cyan/10 px-2 py-0.5 text-[11px] text-neon-cyan"
            >
              {{ genre }}
            </span>
          </div>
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
          <div class="mt-1.5 flex gap-2">
            <input
              :id="titleInputId"
              v-model="draftTitle"
              type="text"
              maxlength="120"
              required
              autofocus
              class="min-w-0 flex-1 rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2.5 text-sm text-white focus:border-neon-cyan"
            />
            <button
              type="button"
              class="retro-btn-secondary shrink-0 px-3 py-2 text-xs text-neon-cyan"
              :disabled="isSearchingMetadata || !draftTitle.trim()"
              @click="handleSearchMetadata"
            >
              {{ isSearchingMetadata ? 'Recherche…' : '🔍 Identifier' }}
            </button>
          </div>
          <p v-if="lookupFeedback" class="mt-1.5 text-xs text-slate-300">
            {{ lookupFeedback }}
          </p>

          <!-- Multi-result metadata & cover picker (IGDB / Wikipedia) -->
          <div
            v-if="searchCandidates.length > 0"
            class="mt-2.5 space-y-1.5 rounded-xl border border-neon-cyan/30 bg-dark/90 p-2"
            role="listbox"
            aria-label="Résultats de recherche de fiche de jeu"
          >
            <button
              v-for="candidate in searchCandidates"
              :key="candidate.id"
              type="button"
              role="option"
              aria-selected="false"
              class="flex w-full items-center gap-3 rounded-lg border border-transparent p-2 text-left transition-colors hover:border-neon-cyan/50 hover:bg-dark-surface"
              @click="applyCandidate(candidate)"
            >
              <div
                class="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-700 bg-dark-surface"
              >
                <img
                  v-if="candidate.coverUrl"
                  :src="candidate.coverUrl"
                  :alt="`Jaquette de ${candidate.title}`"
                  class="h-full w-full object-cover"
                />
                <span v-else class="font-mono text-[10px] text-slate-500">N/A</span>
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="truncate text-sm font-medium text-white">
                    {{ candidate.title }}
                  </span>
                  <span
                    v-if="candidate.releaseYear"
                    class="shrink-0 font-mono text-[11px] text-slate-400"
                  >
                    {{ candidate.releaseYear }}
                  </span>
                  <span
                    class="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-neon-cyan"
                  >
                    {{ candidate.source === 'igdb' ? 'IGDB' : 'Wiki' }}
                  </span>
                </div>
                <p v-if="candidate.genres?.length" class="truncate text-[11px] text-slate-400">
                  {{ candidate.genres.join(' · ') }}
                </p>
                <p v-if="candidate.description" class="mt-0.5 line-clamp-2 text-xs text-slate-300">
                  {{ candidate.description }}
                </p>
              </div>
            </button>
          </div>
        </div>

        <div>
          <label :for="descInputId" class="block text-sm font-medium text-slate-200">
            Description du jeu
          </label>
          <textarea
            :id="descInputId"
            v-model="draftDescription"
            rows="3"
            maxlength="320"
            placeholder="Synopsis ou résumé du jeu…"
            class="mt-1.5 w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-neon-cyan"
          />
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
                title="Revenir à la détection automatique"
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
            placeholder="Laisser vide pour la jaquette auto, ou coller une URL"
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

        <div
          v-if="availableLinkOptions.length > 0 || props.game.saveKey"
          class="space-y-2 rounded-xl border border-sky-400/30 bg-sky-500/5 p-3.5"
        >
          <label :for="saveLinkSelectId" class="block text-xs font-medium text-sky-200">
            Continuité des sauvegardes cloud (PC ↔ mobile)
          </label>
          <select
            :id="saveLinkSelectId"
            v-model="draftSaveKey"
            class="w-full rounded-xl border border-slate-600/70 bg-dark px-3 py-2 text-xs text-slate-100 focus:border-neon-cyan"
          >
            <option value="">Sauvegardes propres à ce fichier</option>
            <option
              v-for="entry in availableLinkOptions"
              :key="entry.gameHash"
              :value="entry.gameHash"
            >
              Lié à : {{ entry.title }}
              {{
                entry.cloudSaveSlots?.length
                  ? `(${entry.cloudSaveSlots.length} save${entry.cloudSaveSlots.length > 1 ? 's' : ''})`
                  : ''
              }}
            </option>
          </select>
          <p class="text-[11px] text-slate-400">
            Associe cette ROM ou archive à une fiche cloud existante si le fichier diffère entre ton PC et ton téléphone.
          </p>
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
