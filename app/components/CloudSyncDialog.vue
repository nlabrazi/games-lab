<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useLibrary } from '~/composables/useLibrary'

const open = defineModel<boolean>('open', { default: false })

const dialogRef = ref<HTMLDialogElement | null>(null)
const password = ref('')
const titleId = useId()
const passwordInputId = useId()

const { configured, authenticated, isLoading, errorMessage, refreshSession, login, logout } =
  useCloudAuth()
const { syncCloudLibrary, clearCloudHistory } = useLibrary()

const isOutsideDialog = (event: PointerEvent, dialog: HTMLDialogElement): boolean => {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

let pressedOutside = false

const handlePointerDown = (event: PointerEvent) => {
  const dialog = dialogRef.value
  if (!dialog) return
  pressedOutside = isOutsideDialog(event, dialog)
}

const handlePointerUp = (event: PointerEvent) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (pressedOutside && isOutsideDialog(event, dialog)) {
    dialog.close()
  }
  pressedOutside = false
}

const handleDialogClose = () => {
  const dialog = dialogRef.value
  if (dialog) {
    dialog.returnValue = ''
  }
  password.value = ''
  open.value = false
}

const closeDialog = () => {
  dialogRef.value?.close()
}

const handleSubmit = async () => {
  if (!password.value.trim() || isLoading.value) return
  const ok = await login(password.value)
  if (ok) {
    password.value = ''
    await syncCloudLibrary()
    closeDialog()
  }
}

const handleLogout = async () => {
  await logout()
  clearCloudHistory()
  closeDialog()
}

watch(open, async (isOpen) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (isOpen) {
    await refreshSession()
    if (!dialog.open) {
      dialog.showModal()
    }
  } else if (dialog.open) {
    dialog.close()
  }
})

onMounted(() => {
  const dialog = dialogRef.value
  if (!dialog) return

  // Progressive fallback for browsers without native <dialog closedby="any">
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('pointerdown', handlePointerDown)
    dialog.addEventListener('pointerup', handlePointerUp)
  }

  if (open.value && !dialog.open) {
    dialog.showModal()
  }
})

onBeforeUnmount(() => {
  const dialog = dialogRef.value
  if (!dialog) return
  dialog.removeEventListener('pointerdown', handlePointerDown)
  dialog.removeEventListener('pointerup', handlePointerUp)
})
</script>

<template>
  <dialog
    ref="dialogRef"
    v-bind="{ closedby: 'any' }"
    :aria-labelledby="titleId"
    class="cloud-dialog m-auto w-[min(92vw,28rem)] rounded-2xl border border-neon-cyan/40 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/70"
    @close="handleDialogClose"
  >
    <div class="p-6">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 :id="titleId" class="font-pixel text-sm leading-relaxed text-neon-cyan">
            Sync Cloud
          </h1>
          <p class="mt-1 text-sm text-slate-300">
            Accède à ton historique de bibliothèque, à tes BIOS privés serveur et synchronise tes sauvegardes entre PC et smartphone — sans jamais héberger tes ROMs.
          </p>
        </div>
        <button
          type="button"
          aria-label="Fermer la fenêtre Sync Cloud"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-sm"
          @click="closeDialog"
        >
          ✕
        </button>
      </div>

      <div v-if="!configured" class="mt-5 rounded-xl border border-amber-400/35 bg-amber-500/10 p-4 text-sm text-amber-100">
        <p class="font-semibold text-amber-300">Sync Cloud non configurée sur ce serveur</p>
        <p class="mt-1.5 text-slate-300">
          Définis <code class="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-neon-cyan">NUXT_SYNC_PASSWORD</code>
          dans le fichier <code class="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs">.env</code> du serveur pour activer la sauvegarde cloud.
          Tes sauvegardes locales et l'export/import restent pleinement actifs.
        </p>
      </div>

      <div v-else-if="authenticated" class="mt-5 space-y-4">
        <div class="flex items-center gap-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4">
          <span class="h-3 w-3 shrink-0 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400" aria-hidden="true" />
          <div class="text-sm">
            <p class="font-semibold text-emerald-300">Session cloud déverrouillée</p>
            <p class="text-slate-300">Ton historique, tes sauvegardes (SRAM, save states, DOS) et tes BIOS privés serveur sont actifs.</p>
          </div>
        </div>

        <div class="flex justify-end gap-2">
          <button type="button" class="retro-btn-secondary text-sm" @click="closeDialog">
            Fermer
          </button>
          <button
            type="button"
            class="retro-btn-secondary border-rose-400/40 text-sm text-rose-200 hover:border-rose-400"
            :disabled="isLoading"
            @click="handleLogout"
          >
            Verrouiller la session
          </button>
        </div>
      </div>

      <form v-else class="mt-5 space-y-4" @submit.prevent="handleSubmit">
        <div>
          <label :for="passwordInputId" class="block text-sm font-medium text-slate-200">
            Mot de passe de synchronisation
          </label>
          <input
            :id="passwordInputId"
            v-model="password"
            type="password"
            autocomplete="current-password"
            autofocus
            required
            placeholder="Mot de passe configuré dans .env"
            class="mt-1.5 w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-neon-cyan"
          />
        </div>

        <p
          v-if="errorMessage"
          role="alert"
          class="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-sm text-rose-200"
        >
          {{ errorMessage }}
        </p>

        <div class="flex justify-end gap-2 pt-1">
          <button type="button" class="retro-btn-secondary text-sm" @click="closeDialog">
            Annuler
          </button>
          <button
            type="submit"
            class="retro-btn-primary text-sm"
            :disabled="isLoading || !password.trim()"
          >
            {{ isLoading ? 'Vérification...' : 'Déverrouiller le cloud' }}
          </button>
        </div>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.cloud-dialog:not([open]) {
  display: none;
}
</style>
