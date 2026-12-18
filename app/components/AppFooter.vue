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
    <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
      <div class="flex items-center gap-2">
        <span class="font-pixel text-[10px] text-neon-cyan">Games Lab</span>
        <span
          class="rounded border border-neon-cyan/30 bg-neon-cyan/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
          title="Bring Your Own ROM — aucune ROM hébergée sur le serveur"
        >
          BYOR
        </span>
      </div>

      <nav aria-label="Liens de pied de page" class="flex items-center gap-1">
        <button
          type="button"
          class="footer-icon-btn"
          title="Aide, contrôles & FAQ"
          aria-label="Aide, contrôles et FAQ"
          @click="emit('openHelp')"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-6 w-6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.85"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <path d="M12 17h.01" />
          </svg>
        </button>

        <button
          type="button"
          class="footer-icon-btn"
          title="Sync Cloud des sauvegardes"
          aria-label="Ouvrir Sync Cloud"
          @click="emit('openCloudSync')"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-6 w-6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.85"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
          </svg>
        </button>

        <a
          href="https://github.com/nlabrazi/games-lab"
          target="_blank"
          rel="noopener noreferrer"
          class="footer-icon-btn no-underline"
          title="Code source sur GitHub"
          aria-label="Code source sur GitHub"
        >
          <svg viewBox="0 0 24 24" class="h-6 w-6 fill-current" aria-hidden="true">
            <path
              d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.4-5.26 5.68.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
            />
          </svg>
        </a>

        <a
          href="https://www.nabster.dev/"
          target="_blank"
          rel="noopener noreferrer"
          class="footer-icon-btn no-underline"
          title="Portfolio nabster.dev"
          aria-label="Portfolio nabster.dev"
        >
          <svg
            viewBox="0 0 24 24"
            class="h-6 w-6"
            fill="none"
            stroke="currentColor"
            stroke-width="1.85"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M2 12h20" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
          </svg>
        </a>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.footer-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.75rem;
  height: 2.75rem;
  border: 0;
  border-radius: 0.625rem;
  background: transparent;
  color: #94a3b8;
  cursor: pointer;
  transition: color 150ms ease, background-color 150ms ease, transform 120ms ease;
}

.footer-icon-btn:hover {
  color: var(--accent-cyan);
  background: rgba(0, 255, 245, 0.1);
}

.footer-icon-btn:active {
  transform: scale(0.94);
}
</style>
