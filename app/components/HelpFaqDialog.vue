<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

const open = defineModel<boolean>('open', { default: false })

const dialogRef = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const faqHeadingId = useId()

const keyboardBindings = [
  { action: 'Croix directionnelle', qwerty: 'Flèches (↑ ↓ ← →)', azerty: 'Flèches (↑ ↓ ← →)' },
  { action: 'Bouton B / A', qwerty: 'Z / X', azerty: 'W / X' },
  { action: 'Bouton Y / X (SNES)', qwerty: 'A / S', azerty: 'Q / S' },
  { action: 'Gâchettes L / R', qwerty: 'Q / W', azerty: 'A / Z' },
  { action: 'Start / Select', qwerty: 'Entrée / Shift droit', azerty: 'Entrée / Shift droit' },
] as const

const faqItems = [
  {
    q: 'Mes ROMs ou ISOs sont-elles envoyées sur le serveur ?',
    a: 'Non, jamais. Tes fichiers de jeux restent stockés uniquement sur ton appareil dans le stockage local du navigateur (OPFS / IndexedDB). Seules tes sauvegardes (quelques Ko à quelques Mo) peuvent être synchronisées si tu déverrouilles Sync Cloud.',
  },
  {
    q: 'Comment mes sauvegardes se synchronisent-elles entre PC et smartphone ?',
    a: "Games Lab calcule une empreinte unique (SHA-256) sur ton fichier ROM directement dans le navigateur. Si tu charges le même jeu sur ton PC puis sur ton téléphone avec Sync Cloud déverrouillé, l'application reconnaît automatiquement la partie et synchronise ta SRAM ou tes Save States.",
  },
  {
    q: 'D’où viennent les jaquettes (covers) et puis-je les personnaliser ?',
    a: 'Pour les consoles, Games Lab tente automatiquement de récupérer la jaquette officielle depuis le dépôt public Libretro Thumbnails (noms No-Intro). Tu peux aussi cliquer sur « Fiche » sur n’importe quelle tuile pour modifier le titre, la brève description ou importer ta propre image.',
  },
  {
    q: 'Quelle est la différence entre SRAM et Save States ?',
    a: 'La SRAM correspond à la sauvegarde intégrée au jeu (comme la pile d’une cartouche : menu Sauvegarder dans Pokémon, Zelda, etc.). Les Save States (Slots 1 à 3) capturent instantanément l’état exact de la console pour reprendre à la seconde près sur smartphone.',
  },
  {
    q: 'Comment jouer facilement sur smartphone ou avec une manette ?',
    a: 'En mode portrait, l’écran du jeu est placé en haut sans jamais être recouvert et la manette virtuelle adaptée à ta console apparaît en bas. Si tu connectes une manette Bluetooth (Xbox, DualSense, 8BitDo…), les boutons tactiles se masquent automatiquement.',
  },
] as const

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
  if (open.value && !dialog.open) {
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
    class="help-dialog m-auto max-h-[90dvh] w-[min(94vw,42rem)] overflow-y-auto rounded-2xl border border-neon-cyan/40 bg-dark-surface p-0 text-slate-100 shadow-2xl shadow-black/80"
    @close="handleClose"
  >
    <div class="space-y-6 p-5 sm:p-6">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 :id="titleId" class="font-pixel text-sm text-neon-cyan">Aide, Contrôles &amp; FAQ</h1>
          <p class="mt-1.5 text-sm text-slate-300">
            Tout savoir pour charger tes jeux rétro, maîtriser les contrôles et synchroniser tes sauvegardes.
          </p>
        </div>
        <button
          type="button"
          autofocus
          aria-label="Fermer l'aide et la FAQ"
          class="retro-btn-secondary shrink-0 px-2.5 py-1.5 text-sm"
          @click="closeDialog"
        >
          ✕
        </button>
      </div>

      <!-- Purpose of Games Lab -->
      <section class="rounded-xl border border-neon-cyan/25 bg-dark/80 p-4 text-sm text-slate-200">
        <h2 class="font-pixel text-[11px] text-neon-magenta">Le principe de Games Lab (BYOR)</h2>
        <p class="mt-2 leading-relaxed text-slate-300">
          <strong>Games Lab</strong> est ton hub rétro-gaming personnel dans le navigateur pour rejouer à tes vieux jeux
          <strong>consoles &amp; arcade (GB, GBC, GBA, SNES, NES, Mega Drive, Master System, Game Gear, Sega 32X, PlayStation 1, PC Engine, Neo Geo Pocket, WonderSwan, Atari Lynx, Arcade FBNeo)</strong>,
          <strong>Commodore Amiga (.adf, .ipf, .lha, .hdf, .zip)</strong> et
          <strong>MS-DOS (.jsdos ou .zip bruts)</strong> sur PC comme sur smartphone — sans rien installer et sans jamais héberger tes ROMs (les BIOS restent locaux en OPFS ou optionnellement privés derrière ton mot de passe serveur).
        </p>
      </section>

      <!-- Controls guide -->
      <section class="space-y-3">
        <h2 class="font-pixel text-[11px] text-neon-cyan">Contrôles Clavier (PC)</h2>
        <div
          class="overflow-x-auto rounded-xl border border-slate-700/80 bg-dark/80"
          role="region"
          aria-label="Tableau des touches clavier"
          tabindex="0"
        >
          <table class="w-full border-collapse text-left text-xs sm:text-sm">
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

        <div class="grid gap-3 text-xs text-slate-300 sm:grid-cols-2">
          <div class="rounded-xl border border-slate-700/70 bg-dark/70 p-3.5">
            <p class="font-semibold text-white">📱 Smartphone &amp; Manette Bluetooth</p>
            <p class="mt-1 leading-relaxed">
              En <strong>portrait</strong>, la croix directionnelle glissable (diagonales incluses) et les boutons restent sous l’écran.
              Connecte une manette Bluetooth pour masquer automatiquement le tactile.
            </p>
          </div>
          <div class="rounded-xl border border-slate-700/70 bg-dark/70 p-3.5">
            <p class="font-semibold text-white">💾 Jeux MS-DOS (.zip &amp; .jsdos)</p>
            <p class="mt-1 leading-relaxed">
              Charge directement un <strong>.zip DOS brut</strong> (l’exécutable principal est détecté et modifiable à tout moment).
              Sur PC : curseur système masqué automatiquement, ratio natif sans décalage et bouton <strong>⚙ js-dos</strong> (ou barre gauche) pour toutes les options (capture souris, sensibilité, ratio, volume, turbo CPU).
              Sur mobile : mode <strong>Direct</strong> sans aucune pastille en bas (tap = clic exact, 2 doigts = clic droit) ; ouvre <strong>☰ → 🎮</strong> pour afficher Trackpad, Pad, clavier virtuel ou raccourcis <strong>Perso</strong>.
            </p>
          </div>
        </div>
      </section>

      <!-- FAQ Accordion (native details/summary per modern-web-guidance) -->
      <section class="faq-accordion space-y-2" :aria-labelledby="faqHeadingId">
        <h2 :id="faqHeadingId" class="font-pixel text-[11px] text-neon-cyan">Questions fréquentes</h2>

        <details
          v-for="item in faqItems"
          :key="item.q"
          class="faq-item rounded-xl border border-slate-700/80 bg-dark/80"
        >
          <summary class="faq-summary px-3.5 py-3 text-sm font-medium text-white">
            {{ item.q }}
          </summary>
          <p class="px-3.5 pb-3.5 text-sm leading-relaxed text-slate-300">
            {{ item.a }}
          </p>
        </details>
      </section>

      <div class="flex justify-end pt-1">
        <button type="button" class="retro-btn-primary text-sm" @click="closeDialog">
          C'est compris
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.help-dialog:not([open]) {
  display: none;
}

.faq-summary {
  list-style: none;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  cursor: pointer;
}

.faq-summary::-webkit-details-marker {
  display: none;
}

.faq-summary::before {
  content: "▸";
  flex-shrink: 0;
  color: var(--accent-cyan);
  font-size: 0.85rem;
  transform: rotate(0deg);
}

.faq-item[open] > .faq-summary::before {
  transform: rotate(90deg);
}

@media (prefers-reduced-motion: no-preference) {
  .faq-summary::before {
    transition: transform 180ms ease;
  }

  .faq-item::details-content {
    interpolate-size: allow-keywords;
    overflow: clip;
    contain: layout;
    transition:
      block-size 220ms ease,
      content-visibility 220ms ease allow-discrete;
  }

  .faq-item:not([open])::details-content {
    block-size: 0;
  }
}
</style>
