<script setup lang="ts">
const emit = defineEmits<{
  openHelp: []
  openCloudSync: []
}>()
</script>

<template>
  <footer
    class="mt-auto border-t border-neon-cyan/20 bg-dark/90 backdrop-blur-md"
    style="padding-bottom: env(safe-area-inset-bottom, 0px);"
  >
    <div
      class="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="space-y-1">
        <p class="font-pixel text-[10px] text-neon-cyan">Games Lab V2</p>
        <p class="text-slate-400">
          Hub rétro-gaming BYOR dans le navigateur · Aucune ROM hébergée sur le serveur · Stockage local OPFS &amp; sauvegardes cloud optionnelles.
        </p>
      </div>

      <nav aria-label="Liens de pied de page" class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="retro-btn-secondary px-3 py-1.5 text-xs"
          @click="emit('openHelp')"
        >
          ? Aide &amp; Contrôles
        </button>
        <button
          type="button"
          class="retro-btn-secondary px-3 py-1.5 text-xs"
          @click="emit('openCloudSync')"
        >
          ☁ Sync Cloud
        </button>
        <a
          href="https://github.com/nlabrazi/games-lab"
          target="_blank"
          rel="noopener noreferrer"
          class="retro-btn-secondary px-3 py-1.5 text-xs no-underline"
        >
          GitHub
        </a>
        <a
          href="https://www.nabster.dev/"
          target="_blank"
          rel="noopener noreferrer"
          class="retro-btn-secondary px-3 py-1.5 text-xs no-underline"
        >
          nabster.dev
        </a>
      </nav>
    </div>
  </footer>
</template>
