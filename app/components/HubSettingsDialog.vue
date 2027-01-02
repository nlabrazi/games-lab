<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useCloudAuth } from '~/composables/useCloudAuth'
import { useLibrary } from '~/composables/useLibrary'
import { SYSTEMS } from '~/data/systems'
import type { LocalBiosRecord, StorageUsageEstimate, SystemId } from '~/types/emulator'
import {
  deleteBiosFile,
  importBiosFile,
  listBiosForSystem,
  listServerBiosForSystem,
  type ServerBiosSummary,
} from '~/utils/bios-storage'

export type HubSettingsTab = 'cloud' | 'bios' | 'storage' | 'help'

const open = defineModel<boolean>('open', { default: false })
const activeTab = defineModel<HubSettingsTab>('tab', { default: 'cloud' })

const props = defineProps<{
  storage: StorageUsageEstimate
  localGamesCount: number
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const tabRefs = ref<Array<HTMLButtonElement | null>>([])
const biosInputRefs = ref<Record<string, HTMLInputElement | null>>({})

const titleId = useId()
const passwordInputId = useId()

const password = ref('')
const biosFeedback = ref('')
const biosError = ref('')
const localBiosBySystem = ref<Record<string, LocalBiosRecord[]>>({})
const serverBiosBySystem = ref<Record<string, ServerBiosSummary[]>>({})

const { configured, authenticated, isLoading, errorMessage, refreshSession, login, logout } =
  useCloudAuth()
const { syncCloudLibrary, clearCloudHistory } = useLibrary()

const tabs: ReadonlyArray<{ id: HubSettingsTab; label: string }> = [
  { id: 'cloud', label: 'Cloud' },
  { id: 'bios', label: 'BIOS' },
  { id: 'storage', label: 'Stockage' },
  { id: 'help', label: 'Aide' },
]

const biosSystems = computed(() => SYSTEMS.filter((s) => Boolean(s.biosSpec)))

const keyboardBindings = [
  { action: 'Croix directionnelle', azerty: 'Flèches (↑ ↓ ← →)', qwerty: 'Flèches (↑ ↓ ← →)' },
  { action: 'Bouton B / A', azerty: 'W / X', qwerty: 'Z / X' },
  { action: 'Bouton Y / X (SNES)', azerty: 'Q / S', qwerty: 'A / S' },
  { action: 'Gâchettes L / R', azerty: 'A / Z', qwerty: 'Q / W' },
  { action: 'Start / Select', azerty: 'Entrée / Shift droit', qwerty: 'Entrée / Shift droit' },
] as const

const faqItems = [
  {
    q: 'Mes ROMs sont-elles envoyées sur le serveur ?',
    a: 'Non, jamais. Tes fichiers restent stockés uniquement sur ton appareil (OPFS / IndexedDB). Seules tes sauvegardes et ton historique peuvent être synchronisés si tu déverrouilles Sync Cloud avec ton mot de passe.',
  },
  {
    q: 'Quelle différence entre SRAM et Save States ?',
    a: "La SRAM est la sauvegarde interne du jeu (pile de cartouche). Les Save States (Slots 1 à 3 et autosave) capturent instantanément l'état complet de la console pour reprendre à la seconde près.",
  },
  {
    q: 'Comment jouer sur smartphone ou avec une manette ?',
    a: 'En portrait, la manette tactile reste sous le jeu sans jamais le couvrir. Si tu connectes une manette Bluetooth (Xbox, DualSense, 8BitDo…), les contrôles tactiles se masquent automatiquement.',
  },
  {
    q: 'Comment fonctionne le mode MS-DOS (.zip / .jsdos) ?',
    a: 'Charge un .zip DOS brut ou un .jsdos. Sur PC : curseur natif masqué, ratio 1:1 et options via « ⚙ js-dos ». Sur mobile : mode Direct sans pastille en bas (tap = clic exact, 2 doigts = clic droit) ; ouvre « ☰ → 🎮 » pour Trackpad, clavier ou raccourcis.',
  },
] as const

const refreshAllBios = async () => {
  if (import.meta.server) return
  const nextLocal: Record<string, LocalBiosRecord[]> = {}
  const nextServer: Record<string, ServerBiosSummary[]> = {}

  await Promise.all(
    biosSystems.value.map(async (sys) => {
      const [localList, serverList] = await Promise.all([
        listBiosForSystem(sys.id).catch(() => []),
        authenticated.value ? listServerBiosForSystem(sys.id).catch(() => []) : Promise.resolve([]),
      ])
      nextLocal[sys.id] = localList
      const localNames = new Set(localList.map((b) => b.fileName))
      nextServer[sys.id] = serverList.filter((b) => !localNames.has(b.fileName))
    }),
  )

  localBiosBySystem.value = nextLocal
  serverBiosBySystem.value = nextServer
}

const handleImportBios = async (systemId: SystemId, event: Event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.length) return
  const files = Array.from(input.files)
  input.value = ''
  biosFeedback.value = ''
  biosError.value = ''

  for (const file of files) {
    try {
      const saved = await importBiosFile(systemId, file)
      biosFeedback.value = `BIOS local « ${saved.fileName} » enregistré sur cet appareil.`
    } catch (error) {
      biosError.value =
        error instanceof Error ? error.message : "Impossible d'importer ce fichier BIOS."
    }
  }
  await refreshAllBios()
}

const handleDeleteBios = async (systemId: SystemId, fileName: string) => {
  biosFeedback.value = ''
  biosError.value = ''
  await deleteBiosFile(systemId, fileName)
  await refreshAllBios()
  biosFeedback.value = `BIOS local « ${fileName} » retiré de cet appareil.`
}

const handleLogin = async () => {
  if (!password.value.trim() || isLoading.value) return
  const ok = await login(password.value)
  if (ok) {
    password.value = ''
    await Promise.all([syncCloudLibrary(), refreshAllBios()])
  }
}

const handleLogout = async () => {
  await logout()
  clearCloudHistory()
  await refreshAllBios()
}

const selectTab = (next: HubSettingsTab, moveFocus = false) => {
  activeTab.value = next
  if (moveFocus) {
    const idx = tabs.findIndex((t) => t.id === next)
    tabRefs.value[idx]?.focus()
  }
}

const handleTabKeydown = (event: KeyboardEvent, currentIndex: number) => {
  const total = tabs.length
  let nextIndex: number | null = null
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % total
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + total) % total
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = total - 1
  if (nextIndex === null) return

  event.preventDefault()
  const target = tabs[nextIndex]
  if (target) selectTab(target.id, true)
}

const closeDialog = () => {
  dialogRef.value?.close()
}

const handleDialogClose = () => {
  const dialog = dialogRef.value
  if (dialog) dialog.returnValue = ''
  password.value = ''
  biosFeedback.value = ''
  biosError.value = ''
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

watch(open, async (isOpen) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (isOpen) {
    await refreshSession()
    await refreshAllBios()
    if (!dialog.open) dialog.showModal()
  } else if (dialog.open) {
    dialog.close()
  }
})

watch(authenticated, () => {
  if (open.value) {
    void refreshAllBios()
  }
})

onMounted(() => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
  }
  if (open.value && !dialog.open) {
    void refreshSession().then(() => refreshAllBios())
    dialog.showModal()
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
    class="settings-dialog m-auto max-h-[90dvh] w-[min(94vw,40rem)] overflow-y-auto rounded-2xl border border-slate-700/80 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/80"
    @close="handleDialogClose"
  >
    <div class="p-5 sm:p-6">
      <div class="flex items-center justify-between gap-4">
        <h1 :id="titleId" class="font-pixel text-sm text-neon-cyan">Paramètres</h1>
        <button
          type="button"
          autofocus
          aria-label="Fermer les paramètres"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-sm"
          @click="closeDialog"
        >
          ✕
        </button>
      </div>

      <!-- Accessible single-row tablist -->
      <div
        role="tablist"
        aria-label="Sections des paramètres"
        class="settings-tablist mt-4 flex gap-1 overflow-x-auto border-b border-slate-700/70"
      >
        <button
          v-for="(item, index) in tabs"
          :key="item.id"
          :id="`settings-tab-${item.id}`"
          :ref="
            (el) => {
              tabRefs[index] = el as HTMLButtonElement | null
            }
          "
          type="button"
          role="tab"
          :aria-selected="activeTab === item.id"
          :tabindex="activeTab === item.id ? 0 : -1"
          class="settings-tab relative shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors"
          :class="activeTab === item.id ? 'text-neon-cyan' : 'text-slate-400 hover:text-white'"
          @click="selectTab(item.id)"
          @keydown="handleTabKeydown($event, index)"
        >
          <span class="inline-flex items-center gap-1.5">
            <span>{{ item.label }}</span>
            <span
              v-if="item.id === 'cloud' && authenticated"
              class="h-2 w-2 rounded-full bg-emerald-400"
              aria-hidden="true"
            />
          </span>
        </button>
      </div>

      <!-- Tab 1: Cloud Sync -->
      <div
        role="tabpanel"
        aria-labelledby="settings-tab-cloud"
        :hidden="activeTab !== 'cloud'"
      >
        <div class="pt-5">
          <p class="text-sm text-slate-300">
            Synchronise ton historique de bibliothèque, tes sauvegardes et tes BIOS privés entre PC et smartphone. Tes ROMs restent 100 % locales.
          </p>

          <div
            v-if="!configured"
            class="mt-4 rounded-xl border border-amber-400/35 bg-amber-500/10 p-4 text-sm text-amber-100"
          >
            <p class="font-semibold text-amber-300">Sync Cloud désactivée sur ce serveur</p>
            <p class="mt-1.5 text-slate-300">
              Définis
              <code class="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-neon-cyan">
                NUXT_SYNC_PASSWORD
              </code>
              en variable d'environnement pour activer la synchronisation. Le mode 100 % local reste pleinement actif.
            </p>
          </div>

          <div v-else-if="authenticated" class="mt-4 space-y-4">
            <div
              class="flex items-center gap-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4"
            >
              <span
                class="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400"
                aria-hidden="true"
              />
              <div class="text-sm">
                <p class="font-semibold text-emerald-300">Session cloud active</p>
                <p class="text-slate-300">
                  Sauvegardes (SRAM, Save States, DOS), historique et BIOS privés synchronisés.
                </p>
              </div>
            </div>

            <div class="flex justify-end">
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

          <form v-else class="mt-4 space-y-4" @submit.prevent="handleLogin">
            <div>
              <label :for="passwordInputId" class="block text-sm font-medium text-slate-200">
                Mot de passe de synchronisation
              </label>
              <input
                :id="passwordInputId"
                v-model="password"
                type="password"
                autocomplete="current-password"
                required
                placeholder="Mot de passe configuré dans .env"
                class="mt-1.5 w-full rounded-xl border border-slate-600/70 bg-dark px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-neon-cyan"
              />
            </div>

            <p
              v-if="errorMessage"
              role="alert"
              class="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-sm text-rose-200"
            >
              {{ errorMessage }}
            </p>

            <div class="flex justify-end">
              <button
                type="submit"
                class="retro-btn-primary text-sm"
                :disabled="isLoading || !password.trim()"
              >
                {{ isLoading ? 'Vérification…' : 'Déverrouiller le cloud' }}
              </button>
            </div>
          </form>
        </div>
      </div>

      <!-- Tab 2: BIOS Manager -->
      <div
        role="tabpanel"
        aria-labelledby="settings-tab-bios"
        :hidden="activeTab !== 'bios'"
      >
        <div class="space-y-3 pt-5">
          <p class="text-sm text-slate-300">
            Les BIOS importés restent stockés localement (OPFS) et sont prioritaires sur les éventuels BIOS privés du serveur.
          </p>

          <p
            v-if="biosFeedback"
            role="status"
            class="rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {{ biosFeedback }}
          </p>
          <p
            v-if="biosError"
            role="alert"
            class="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
          >
            {{ biosError }}
          </p>

          <div
            v-for="sys in biosSystems"
            :key="sys.id"
            class="rounded-xl border border-slate-700/70 bg-dark/70 p-3.5"
          >
            <input
              :ref="
                (el) => {
                  biosInputRefs[sys.id] = el as HTMLInputElement | null
                }
              "
              type="file"
              multiple
              :accept="sys.biosSpec?.accept"
              class="sr-only"
              :aria-label="`Importer un fichier ${sys.biosSpec?.label ?? sys.name}`"
              @change="handleImportBios(sys.id, $event)"
            />

            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span
                  class="rounded border px-1.5 py-0.5 font-pixel text-[9px]"
                  :style="{
                    borderColor: `${sys.accentColor}88`,
                    color: sys.accentColor,
                  }"
                >
                  {{ sys.shortName }}
                </span>
                <span class="text-sm font-medium text-white">{{ sys.name }}</span>
              </div>

              <button
                type="button"
                class="retro-btn-secondary px-2.5 py-1 text-xs"
                @click="biosInputRefs[sys.id]?.click()"
              >
                + Importer BIOS
              </button>
            </div>

            <p v-if="sys.biosSpec?.hint" class="mt-1.5 text-xs text-slate-400">
              {{ sys.biosSpec.hint }}
            </p>

            <div
              v-if="
                (localBiosBySystem[sys.id]?.length ?? 0) > 0 ||
                (serverBiosBySystem[sys.id]?.length ?? 0) > 0
              "
              class="mt-2.5 flex flex-wrap gap-1.5"
            >
              <span
                v-for="bios in localBiosBySystem[sys.id] ?? []"
                :key="bios.id"
                class="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-200"
              >
                <span>{{ bios.fileName }}</span>
                <button
                  type="button"
                  class="min-h-0 text-rose-300 hover:text-rose-200"
                  :aria-label="`Supprimer le BIOS ${bios.fileName}`"
                  @click="handleDeleteBios(sys.id, bios.fileName)"
                >
                  ✕
                </button>
              </span>

              <span
                v-for="bios in serverBiosBySystem[sys.id] ?? []"
                :key="`srv:${bios.fileName}`"
                class="inline-flex items-center gap-1 rounded-md border border-neon-cyan/40 bg-neon-cyan/10 px-2 py-0.5 font-mono text-[11px] text-neon-cyan"
                :title="bios.label"
              >
                <span aria-hidden="true">☁</span>
                <span>{{ bios.fileName }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Tab 3: Local Storage -->
      <div
        role="tabpanel"
        aria-labelledby="settings-tab-storage"
        :hidden="activeTab !== 'storage'"
      >
        <div class="space-y-4 pt-5">
          <StorageMeter :storage="props.storage" :games-count="props.localGamesCount" />

          <p class="text-xs leading-relaxed text-slate-400">
            Les ROMs importées sont mises en cache dans l'Origin Private File System (OPFS) ou IndexedDB de ton navigateur. Supprimer un jeu depuis son menu « ⋯ » libère immédiatement l'espace local.
          </p>
        </div>
      </div>

      <!-- Tab 4: Help, Controls & FAQ -->
      <div
        role="tabpanel"
        aria-labelledby="settings-tab-help"
        :hidden="activeTab !== 'help'"
      >
        <div class="space-y-5 pt-5">
          <section class="space-y-2.5">
            <h2 class="text-xs font-semibold uppercase tracking-wider text-neon-cyan">
              Contrôles clavier (PC)
            </h2>
            <div
              class="overflow-x-auto rounded-xl border border-slate-700/80 bg-dark/80"
              role="region"
              aria-label="Tableau des touches clavier"
              tabindex="0"
            >
              <table class="w-full border-collapse text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-700/80 text-slate-400">
                    <th class="px-3 py-2 font-medium">Action</th>
                    <th class="px-3 py-2 font-medium">Clavier AZERTY (FR)</th>
                    <th class="px-3 py-2 font-medium">Clavier QWERTY</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-800/80">
                  <tr v-for="row in keyboardBindings" :key="row.action">
                    <td class="px-3 py-2 text-slate-200">{{ row.action }}</td>
                    <td class="px-3 py-2 font-mono text-neon-cyan">{{ row.azerty }}</td>
                    <td class="px-3 py-2 font-mono text-slate-400">{{ row.qwerty }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="space-y-2">
            <h2 class="text-xs font-semibold uppercase tracking-wider text-neon-cyan">
              Questions fréquentes
            </h2>
            <details
              v-for="item in faqItems"
              :key="item.q"
              class="faq-item rounded-xl border border-slate-700/80 bg-dark/80"
            >
              <summary class="faq-summary px-3.5 py-2.5 text-sm font-medium text-white">
                {{ item.q }}
              </summary>
              <p class="px-3.5 pb-3 text-xs leading-relaxed text-slate-300">
                {{ item.a }}
              </p>
            </details>
          </section>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.settings-dialog:not([open]) {
  display: none;
}

.settings-tablist {
  scrollbar-width: none;
}

.settings-tablist::-webkit-scrollbar {
  display: none;
}

.settings-tab[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0 0;
  border-block-end: 2px solid var(--accent-cyan);
}

.faq-summary {
  list-style: none;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}

.faq-summary::-webkit-details-marker {
  display: none;
}

.faq-summary::before {
  content: "▸";
  content: "▸" / "";
  flex-shrink: 0;
  color: var(--accent-cyan);
  font-size: 0.8rem;
}

.faq-item[open] > .faq-summary::before {
  transform: rotate(90deg);
}
</style>
