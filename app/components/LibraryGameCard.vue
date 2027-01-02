<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getSystemDefinition } from '~/data/systems'
import type { LibraryGame } from '~/types/emulator'
import { buildLibretroBoxartCandidates, getMonogram } from '~/utils/cover-art'

const props = defineProps<{
  game: LibraryGame
}>()

const emit = defineEmits<{
  toggleFavorite: [gameHash: string]
  edit: [game: LibraryGame]
  remove: [gameHash: string, deleteSaves: boolean, removeFromCloud?: boolean]
  requestRom: [game: LibraryGame]
}>()

const cardRef = ref<HTMLElement | null>(null)
const menuBtnRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)

const menuOpen = ref(false)
const confirmingDelete = ref(false)
const candidateIndex = ref(0)
const imageLoaded = ref(false)

const system = computed(() => getSystemDefinition(props.game.systemId))
const isCloudOnly = computed(() => props.game.romAvailable === false)
const cloudSaveCount = computed(() => props.game.cloudSaveSlots?.length ?? 0)
const monogram = computed(() => getMonogram(props.game.title))

const coverCandidates = computed<string[]>(() => {
  const list: string[] = []
  if (props.game.coverUrl) {
    list.push(props.game.coverUrl)
  }
  list.push(
    ...buildLibretroBoxartCandidates(props.game.systemId, props.game.fileName, props.game.title),
  )
  if (props.game.fallbackCoverUrl) {
    list.push(props.game.fallbackCoverUrl)
  }
  return list
})

const activeCoverSrc = computed(() => coverCandidates.value[candidateIndex.value] ?? null)

watch(
  () => [props.game.coverUrl, props.game.title, props.game.systemId, props.game.fileName],
  () => {
    candidateIndex.value = 0
    imageLoaded.value = false
  },
)

const handleCoverLoad = () => {
  imageLoaded.value = true
}

const handleCoverError = () => {
  imageLoaded.value = false
  candidateIndex.value += 1
}

const closeMenu = (restoreFocus = false) => {
  menuOpen.value = false
  confirmingDelete.value = false
  if (restoreFocus) {
    menuBtnRef.value?.focus()
  }
}

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  menuOpen.value = true
  confirmingDelete.value = false
  await nextTick()
  const firstItem = menuRef.value?.querySelector<HTMLButtonElement>('button')
  firstItem?.focus()
}

const handleMenuKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(menuRef.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])
  if (items.length === 0) return
  event.preventDefault()
  const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
  let nextIndex = 0
  if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = items.length - 1
  else if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length
  items[nextIndex]?.focus()
}

const handleDocumentPointerDown = (event: PointerEvent) => {
  if (!menuOpen.value || !cardRef.value) return
  if (event.target instanceof Node && !cardRef.value.contains(event.target)) {
    closeMenu()
  }
}

const handleFavoriteClick = () => {
  emit('toggleFavorite', props.game.gameHash)
  closeMenu()
}

const handleEditClick = () => {
  emit('edit', props.game)
  closeMenu()
}

const confirmRemove = (deleteSaves: boolean, removeFromCloud = false) => {
  emit('remove', props.game.gameHash, deleteSaves, removeFromCloud)
  closeMenu()
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
})
</script>

<template>
  <article
    ref="cardRef"
    class="poster-card group relative flex flex-col"
    :style="{ '--card-accent': system.accentColor }"
  >
    <!-- Poster media frame (purely visual so hover effects never trap interactive controls) -->
    <div
      class="poster-frame relative aspect-[3/4] w-full overflow-hidden rounded-xl border transition-all duration-200"
      :class="
        isCloudOnly
          ? 'border-dashed border-sky-400/45 bg-dark-surface/75 group-hover:border-sky-300/80'
          : 'border-white/10 bg-dark-surface group-hover:-translate-y-0.5'
      "
    >
      <!-- Ambient backdrop gradient -->
      <div
        class="pointer-events-none absolute inset-0"
        :style="{
          background: `radial-gradient(circle at 30% 18%, ${system.accentColor}2e, #0a1020 74%)`,
        }"
        aria-hidden="true"
      />

      <!-- Soft blurred cover halo so square/landscape covers sit naturally in 3:4 -->
      <img
        v-if="activeCoverSrc && imageLoaded"
        :src="activeCoverSrc"
        alt=""
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-xl"
      />

      <!-- Minimal fallback cartridge monogram + hardware glyph -->
      <div
        v-show="!imageLoaded || !activeCoverSrc"
        class="poster-fallback pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center"
        aria-hidden="true"
      >
        <ConsoleIcon
          :system-id="props.game.systemId"
          :accent-color="system.accentColor"
          class="h-10 w-14 opacity-80"
        />
        <span
          class="font-pixel text-base tracking-wider opacity-90 sm:text-lg"
          :style="{
            color: system.accentColor,
            textShadow: `0 0 18px ${system.accentColor}55`,
          }"
        >
          {{ monogram }}
        </span>
        <span class="font-mono text-[10px] uppercase tracking-widest text-slate-400">
          {{ system.name }}
        </span>
      </div>

      <!-- Crisp foreground boxart -->
      <img
        v-if="activeCoverSrc"
        :src="activeCoverSrc"
        :alt="`Jaquette de ${props.game.title}`"
        loading="lazy"
        decoding="async"
        class="pointer-events-none relative z-10 h-full w-full rounded-lg object-contain p-1.5 drop-shadow-[0_10px_18px_rgba(0,0,0,0.65)] transition-opacity duration-200"
        :class="[
          imageLoaded ? 'opacity-100' : 'opacity-0',
          isCloudOnly ? 'brightness-90 saturate-75' : '',
        ]"
        @load="handleCoverLoad"
        @error="handleCoverError"
      />

      <!-- Top-left: compact console badge -->
      <span
        class="pointer-events-none absolute top-2 left-2 z-20 inline-flex items-center rounded-md border px-1.5 py-0.5 font-pixel text-[9px] leading-none backdrop-blur-md"
        :style="{
          borderColor: `${system.accentColor}88`,
          backgroundColor: 'rgba(8, 12, 23, 0.82)',
          color: system.accentColor,
        }"
      >
        {{ system.shortName }}
      </span>

      <!-- Bottom-left: cloud-only or cloud saves micro-badge -->
      <div
        v-if="isCloudOnly || cloudSaveCount > 0"
        class="pointer-events-none absolute bottom-2 left-2 z-20"
      >
        <span
          v-if="isCloudOnly"
          class="inline-flex items-center gap-1 rounded-md border border-sky-400/60 bg-dark/88 px-2 py-0.5 text-[10px] font-medium text-sky-200 backdrop-blur-md"
        >
          ☁ ROM à charger
        </span>
        <span
          v-else
          class="inline-flex items-center gap-1 rounded-md border border-emerald-400/45 bg-dark/85 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 backdrop-blur-md"
          :title="`${cloudSaveCount} sauvegarde(s) synchronisée(s) sur le cloud`"
        >
          ☁ {{ cloudSaveCount }}
        </span>
      </div>
    </div>

    <!-- Clean single title below the poster (full-card stretched hit target at z-10) -->
    <h3 class="mt-2 px-0.5 text-sm font-semibold leading-snug text-slate-100">
      <button
        v-if="isCloudOnly"
        type="button"
        class="card-link line-clamp-2 min-h-0 w-full text-left text-slate-100 transition-colors group-hover:text-sky-300"
        @click="emit('requestRom', props.game)"
      >
        {{ props.game.title }}
      </button>
      <NuxtLink
        v-else
        :to="`/play/${props.game.gameHash}`"
        class="card-link line-clamp-2 min-h-0 text-slate-100 no-underline transition-colors group-hover:text-neon-cyan"
      >
        {{ props.game.title }}
      </NuxtLink>
    </h3>

    <!-- Top-right interactive controls (direct child of article, strictly above .card-link::after) -->
    <div class="tile-action absolute top-2 right-2 z-20 flex items-center gap-1">
      <span
        v-if="props.game.favorite"
        class="pointer-events-none flex h-7 w-7 items-center justify-center rounded-full bg-dark/80 text-xs text-neon-magenta backdrop-blur-md"
        title="Favori"
        aria-label="Dans tes favoris"
      >
        ★
      </span>

      <button
        ref="menuBtnRef"
        type="button"
        class="flex h-8 w-8 min-h-0 items-center justify-center rounded-full border border-white/15 bg-dark/80 text-sm text-slate-200 backdrop-blur-md transition-colors hover:border-neon-cyan/70 hover:text-white"
        :aria-expanded="menuOpen"
        aria-haspopup="menu"
        :aria-label="`Options pour ${props.game.title}`"
        @click.stop="toggleMenu"
      >
        ⋯
      </button>
    </div>

    <!-- Contextual action menu (direct child of article at z-30, never clipped or covered) -->
    <div
      v-if="menuOpen"
      ref="menuRef"
      role="menu"
      :aria-label="`Actions pour ${props.game.title}`"
      class="tile-action absolute inset-x-2 top-11 z-30 rounded-xl border border-slate-600/80 bg-[#0b1122]/95 p-1.5 shadow-2xl backdrop-blur-md"
      @click.stop
      @keydown="handleMenuKeydown"
    >
      <div v-if="confirmingDelete" class="space-y-1.5 p-1.5">
        <p class="text-[11px] font-medium text-rose-200">
          {{ isCloudOnly ? 'Retirer de l’historique ?' : 'Supprimer ce jeu ?' }}
        </p>
        <div class="flex flex-col gap-1">
          <template v-if="isCloudOnly">
            <button
              type="button"
              role="menuitem"
              class="menu-item text-rose-200 hover:bg-rose-500/20"
              @click="confirmRemove(false, true)"
            >
              Retirer l'historique
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              role="menuitem"
              class="menu-item text-rose-200 hover:bg-rose-500/20"
              @click="confirmRemove(false, false)"
            >
              ROM seule
            </button>
            <button
              type="button"
              role="menuitem"
              class="menu-item font-semibold text-rose-100 hover:bg-rose-500/30"
              @click="confirmRemove(true, false)"
            >
              ROM + saves
            </button>
          </template>
          <button
            type="button"
            role="menuitem"
            class="menu-item text-slate-300"
            @click="confirmingDelete = false"
          >
            Annuler
          </button>
        </div>
      </div>

      <div v-else class="flex flex-col gap-0.5">
        <button type="button" role="menuitem" class="menu-item" @click="handleFavoriteClick">
          <span aria-hidden="true">{{ props.game.favorite ? '★' : '☆' }}</span>
          <span>{{ props.game.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris' }}</span>
        </button>

        <button type="button" role="menuitem" class="menu-item" @click="handleEditClick">
          <span aria-hidden="true">✎</span>
          <span>Fiche &amp; jaquette</span>
        </button>

        <hr aria-hidden="true" class="my-0.5 border-slate-700/70" />

        <button
          type="button"
          role="menuitem"
          class="menu-item text-rose-300 hover:bg-rose-500/15"
          @click="confirmingDelete = true"
        >
          <span aria-hidden="true">🗑</span>
          <span>{{ isCloudOnly ? 'Retirer du cloud' : 'Supprimer' }}</span>
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped>
.poster-card:hover .poster-frame {
  border-color: color-mix(in oklab, var(--card-accent) 65%, transparent);
  box-shadow: 0 14px 28px -12px color-mix(in oklab, var(--card-accent) 45%, transparent);
}

.poster-card .card-link::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 10;
}

.poster-card .card-link:focus-visible {
  outline: none;
}

.poster-card:has(.card-link:focus-visible) .poster-frame {
  outline: 2px solid var(--accent-cyan);
  outline-offset: 2px;
}

.poster-fallback {
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
  background-size: 20px 20px;
}

.menu-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  min-block-size: 2.25rem;
  border-radius: 0.5rem;
  padding: 0.35rem 0.6rem;
  text-align: left;
  font-size: 0.75rem;
  color: #e2e8f0;
  transition: background-color 120ms ease;
}

.menu-item:hover,
.menu-item:focus-visible {
  background-color: rgba(255, 255, 255, 0.08);
}
</style>
