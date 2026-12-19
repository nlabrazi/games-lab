<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { ChannelTheme } from '~/types/emulator'

const props = withDefaults(
  defineProps<{
    theme: ChannelTheme
    authenticated?: boolean
    isDraggingOver?: boolean
    totalChannelGames?: number
    favoriteCount?: number
    onlyFavorites?: boolean
    searchQuery?: string
  }>(),
  {
    authenticated: false,
    isDraggingOver: false,
    totalChannelGames: 0,
    favoriteCount: 0,
    onlyFavorites: false,
    searchQuery: '',
  },
)

const emit = defineEmits<{
  prevChannel: []
  nextChannel: []
  openCloudSync: []
  'update:onlyFavorites': [value: boolean]
  'update:searchQuery': [value: string]
  dropFiles: [files: File[]]
}>()

const crtLinesEnabled = ref(true)
const isZapping = ref(false)
const localDragActive = ref(false)
let zapTimer: ReturnType<typeof setTimeout> | null = null

const tvStyle = computed(() => ({
  '--tv-accent': props.theme.accentColor,
  '--tv-ambient': props.theme.ambientHex,
  '--tv-glow': props.theme.glowHex,
}))

const triggerChannelZap = () => {
  isZapping.value = false
  if (zapTimer) clearTimeout(zapTimer)
  requestAnimationFrame(() => {
    isZapping.value = true
    zapTimer = setTimeout(() => {
      isZapping.value = false
      zapTimer = null
    }, 190)
  })
}

watch(
  () => props.theme.id,
  () => {
    triggerChannelZap()
  },
)

const handleDragOver = (event: DragEvent) => {
  event.preventDefault()
  localDragActive.value = true
}

const handleDragLeave = (event: DragEvent) => {
  if (
    event.currentTarget instanceof HTMLElement &&
    event.relatedTarget instanceof Node &&
    event.currentTarget.contains(event.relatedTarget)
  ) {
    return
  }
  localDragActive.value = false
}

const handleDrop = (event: DragEvent) => {
  event.preventDefault()
  localDragActive.value = false
  const dropped = event.dataTransfer?.files
  if (!dropped?.length) return
  emit('dropFiles', Array.from(dropped))
}

onBeforeUnmount(() => {
  if (zapTimer) clearTimeout(zapTimer)
})
</script>

<template>
  <section
    :aria-labelledby="`console-tab-${props.theme.id}`"
    role="tabpanel"
    class="retro-tv-wrapper relative isolate"
    :style="tvStyle"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <!-- Ambient living-room wall glow behind the CRT cabinet -->
    <div class="retro-tv-ambient pointer-events-none absolute -inset-x-6 -inset-y-5 -z-10 rounded-[2.5rem] blur-3xl transition-all duration-500" aria-hidden="true" />

    <!-- Vintage CRT TV Cabinet -->
    <div
      class="retro-tv-cabinet relative overflow-hidden rounded-2xl border border-slate-600/45 p-2.5 shadow-2xl sm:rounded-[1.75rem] sm:p-4 lg:grid lg:grid-cols-[minmax(0,1fr)_5.75rem] lg:gap-4 lg:p-5"
    >
      <!-- Mobile compact TV bezel header (replaces bulky side panel on phones) -->
      <div class="mb-2.5 flex items-center justify-between gap-2 px-1 lg:hidden">
        <div class="flex items-center gap-2">
          <span
            class="h-2.5 w-2.5 rounded-full transition-colors"
            :style="{
              backgroundColor: props.authenticated ? '#34d399' : props.theme.accentColor,
              boxShadow: `0 0 10px ${props.authenticated ? '#34d399' : props.theme.accentColor}`,
            }"
            aria-hidden="true"
          />
          <span class="font-pixel text-[10px] tracking-wider text-slate-300">GAMES·TV</span>
          <span class="font-mono text-xs font-semibold" :style="{ color: props.theme.accentColor }">
            {{ props.theme.channelCode }}
          </span>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="tv-hw-btn px-2 py-1 text-xs"
            aria-label="Console précédente"
            @click="emit('prevChannel')"
          >
            ◀
          </button>
          <button
            type="button"
            class="tv-hw-btn px-2 py-1 text-xs"
            aria-label="Console suivante"
            @click="emit('nextChannel')"
          >
            ▶
          </button>
          <button
            type="button"
            class="tv-hw-btn px-2 py-1 font-mono text-[11px]"
            :aria-pressed="crtLinesEnabled"
            aria-label="Activer ou couper les scanlines CRT"
            @click="crtLinesEnabled = !crtLinesEnabled"
          >
            CRT
          </button>
        </div>
      </div>

      <!-- Recessed Curved Glass Screen -->
      <div
        class="retro-tv-bezel-inner relative overflow-hidden rounded-xl border border-slate-900 bg-[#070b15] p-1 sm:rounded-[1.35rem] sm:p-1.5"
      >
        <div
          class="retro-tv-glass relative min-h-[24rem] overflow-hidden rounded-[0.65rem] border border-white/10 p-4 sm:min-h-[28rem] sm:rounded-[1.05rem] sm:p-6"
        >
          <!-- Screen CRT effects (non-blocking pointer-events) -->
          <div
            v-if="crtLinesEnabled"
            class="crt-tube-scanlines pointer-events-none absolute inset-0 z-10 opacity-45"
            aria-hidden="true"
          />
          <div
            class="crt-tube-sheen pointer-events-none absolute inset-0 z-10"
            aria-hidden="true"
          />

          <!-- Brief CRT zap flicker on channel switch -->
          <div
            v-if="isZapping"
            class="crt-zap-flash pointer-events-none absolute inset-0 z-20"
            :style="{
              background: `linear-gradient(to bottom, transparent, ${props.theme.accentColor}55 48%, rgba(255,255,255,0.65) 50%, ${props.theme.accentColor}44 52%, transparent)`,
            }"
            aria-hidden="true"
          />

          <!-- Drag-and-drop cartridge overlay inside the glass -->
          <div
            v-if="localDragActive || props.isDraggingOver"
            class="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center rounded-xl border-2 border-dashed bg-dark/90 p-6 text-center backdrop-blur-sm"
            :style="{ borderColor: props.theme.accentColor }"
          >
            <ConsoleIcon
              :system-id="props.theme.id"
              :accent-color="props.theme.accentColor"
              class="h-14 w-20 text-white"
            />
            <p
              class="mt-3 font-pixel text-xs sm:text-sm"
              :style="{ color: props.theme.accentColor }"
            >
              Relâche ta cartouche ou archive ici
            </p>
            <p class="mt-1.5 text-sm text-slate-300">
              Import direct sur cet appareil ({{ props.theme.id === 'all' ? 'détection automatique' : props.theme.name }})
            </p>
          </div>

          <!-- TV OSD Top Bar inside the glass -->
          <div class="relative z-10 mb-5 flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex min-w-0 items-center gap-3">
              <span
                class="dynamic-accent-badge shrink-0 rounded-md px-2 py-1 font-pixel text-[10px] leading-none"
                :style="{ '--badge-bg': props.theme.accentColor }"
              >
                {{ props.theme.channelCode }}
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-baseline gap-2">
                  <h2 class="truncate font-pixel text-xs text-white sm:text-sm">
                    {{ props.theme.name }}
                  </h2>
                  <span class="font-mono text-xs text-slate-400">
                    {{ props.theme.releaseYear }}
                  </span>
                </div>
                <p class="mt-0.5 text-xs text-slate-300 sm:text-sm">
                  {{ props.theme.tagline }}
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="props.favoriteCount > 0 || props.onlyFavorites"
                type="button"
                class="rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
                :class="
                  props.onlyFavorites
                    ? 'border-neon-magenta bg-neon-magenta/20 text-pink-100'
                    : 'border-slate-700/80 bg-dark/75 text-slate-300 hover:border-slate-500'
                "
                :aria-pressed="props.onlyFavorites"
                @click="emit('update:onlyFavorites', !props.onlyFavorites)"
              >
                ★ Favoris ({{ props.favoriteCount }})
              </button>

              <div v-if="props.totalChannelGames > 0 || props.searchQuery" class="w-full sm:w-52">
                <label class="sr-only" for="tv-library-search">Rechercher un jeu</label>
                <input
                  id="tv-library-search"
                  :value="props.searchQuery"
                  type="search"
                  placeholder="Rechercher un jeu..."
                  class="w-full rounded-lg border border-slate-700/80 bg-dark/85 px-3 py-1.5 text-sm text-white placeholder:text-slate-400 focus:border-neon-cyan"
                  @input="
                    emit('update:searchQuery', ($event.target as HTMLInputElement).value)
                  "
                />
              </div>
            </div>
          </div>

          <!-- Screen body content -->
          <div class="relative z-10">
            <slot />
          </div>
        </div>
      </div>

      <!-- Desktop vintage TV right hardware panel -->
      <aside
        aria-label="Commandes du téléviseur"
        class="hidden flex-col items-center justify-between rounded-xl border border-slate-700/50 bg-[#121623] px-2.5 py-4 lg:flex"
      >
        <!-- Speaker grille -->
        <div
          class="crt-speaker-grille h-24 w-full rounded-lg border border-slate-800/90 shadow-inner"
          aria-hidden="true"
        />

        <!-- Power / Cloud status LED -->
        <button
          type="button"
          class="group flex flex-col items-center gap-1.5 rounded-lg p-1.5 text-center transition-colors hover:bg-white/5"
          :title="props.authenticated ? 'Session Cloud active' : 'Se connecter à mon historique'"
          @click="emit('openCloudSync')"
        >
          <span
            class="h-3 w-3 rounded-full transition-all"
            :style="{
              backgroundColor: props.authenticated ? '#34d399' : props.theme.accentColor,
              boxShadow: `0 0 12px ${props.authenticated ? '#34d399' : props.theme.accentColor}`,
            }"
            aria-hidden="true"
          />
          <span class="font-mono text-[9px] tracking-wider text-slate-400 group-hover:text-white">
            {{ props.authenticated ? 'CLOUD' : 'POWER' }}
          </span>
        </button>

        <!-- Physical channel zapper buttons -->
        <div class="flex w-full flex-col gap-1.5">
          <button
            type="button"
            class="tv-hw-btn w-full py-2 font-mono text-xs"
            aria-label="Chaîne précédente"
            title="Console précédente"
            @click="emit('prevChannel')"
          >
            CH ▲
          </button>
          <button
            type="button"
            class="tv-hw-btn w-full py-2 font-mono text-xs"
            aria-label="Chaîne suivante"
            title="Console suivante"
            @click="emit('nextChannel')"
          >
            CH ▼
          </button>
          <button
            type="button"
            class="tv-hw-btn mt-1 w-full py-1.5 font-mono text-[10px]"
            :class="crtLinesEnabled ? 'text-neon-cyan border-neon-cyan/45' : 'text-slate-400'"
            :aria-pressed="crtLinesEnabled"
            aria-label="Basculer l'effet CRT"
            title="Activer ou couper les scanlines CRT"
            @click="crtLinesEnabled = !crtLinesEnabled"
          >
            {{ crtLinesEnabled ? 'CRT ON' : 'CRT OFF' }}
          </button>
        </div>

        <!-- Vintage metallic nameplate -->
        <div class="w-full border-t border-slate-700/60 pt-3 text-center">
          <p class="font-pixel text-[8px] leading-relaxed tracking-widest text-slate-400">
            GAMES
            <span class="block" :style="{ color: props.theme.accentColor }">CRT·26</span>
          </p>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.retro-tv-ambient {
  background:
    radial-gradient(
      ellipse at 25% 20%,
      color-mix(in oklab, var(--tv-accent) 28%, transparent),
      transparent 60%
    ),
    radial-gradient(
      ellipse at 80% 80%,
      color-mix(in oklab, var(--tv-glow) 22%, transparent),
      transparent 62%
    );
}

.retro-tv-cabinet {
  background: linear-gradient(
    160deg var(--in-oklab),
    #252c3e 0%,
    #161b2a 52%,
    #0e121e 100%
  );
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    inset 0 -2px 0 rgba(0, 0, 0, 0.65),
    0 24px 60px -18px rgba(0, 0, 0, 0.78),
    0 0 42px -16px color-mix(in oklab, var(--tv-accent) 35%, transparent);
}

.retro-tv-bezel-inner {
  box-shadow:
    inset 0 4px 14px rgba(0, 0, 0, 0.85),
    0 1px 0 rgba(255, 255, 255, 0.08);
}

.retro-tv-glass {
  background: radial-gradient(
    ellipse at 50% 0%,
    color-mix(in oklab, var(--tv-ambient) 92%, #0c1222),
    #070b15 80%
  );
  box-shadow: inset 0 0 54px rgba(0, 0, 0, 0.65);
  transition: background 400ms ease;
}

.tv-hw-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.5rem;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: linear-gradient(180deg, #252c40, #161b2a);
  color: #e2e8f0;
  cursor: pointer;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.09),
    0 2px 4px rgba(0, 0, 0, 0.45);
  transition:
    border-color 140ms ease,
    transform 100ms ease;
}

.tv-hw-btn:hover {
  border-color: var(--tv-accent);
  color: #ffffff;
}

.tv-hw-btn:active {
  transform: translateY(1px);
}
</style>
