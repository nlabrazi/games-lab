<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ALL_CHANNEL_THEME, SYSTEMS } from '~/data/systems'
import type { ChannelId, ChannelTheme, LibraryGame } from '~/types/emulator'

const props = defineProps<{
  games: LibraryGame[]
}>()

const selectedChannel = defineModel<ChannelId>('channel', { default: 'all' })

const tablistRef = ref<HTMLElement | null>(null)
const tabRefs = ref<Array<HTMLButtonElement | null>>([])
const canScrollStart = ref(false)
const canScrollEnd = ref(false)

let resizeObserver: ResizeObserver | null = null

const channels = computed<readonly ChannelTheme[]>(() => [ALL_CHANNEL_THEME, ...SYSTEMS])

const countsByChannel = computed(() => {
  const map = new Map<ChannelId, number>()
  map.set('all', props.games.length)
  for (const game of props.games) {
    map.set(game.systemId, (map.get(game.systemId) ?? 0) + 1)
  }
  return map
})

const updateScrollBounds = () => {
  const scroller = tablistRef.value
  if (!scroller) return
  const maxScroll = scroller.scrollWidth - scroller.clientWidth
  canScrollStart.value = scroller.scrollLeft > 4
  canScrollEnd.value = maxScroll > 4 && scroller.scrollLeft < maxScroll - 4
}

const scrollShelf = (direction: -1 | 1) => {
  const scroller = tablistRef.value
  if (!scroller) return
  const step = Math.max(220, Math.round(scroller.clientWidth * 0.65))
  if (typeof scroller.scrollBy === 'function') {
    scroller.scrollBy({ left: direction * step, behavior: 'smooth' })
  } else {
    scroller.scrollLeft += direction * step
  }
}

const selectChannel = (channelId: ChannelId, focusIndex?: number) => {
  selectedChannel.value = channelId
  const index = focusIndex ?? channels.value.findIndex((c) => c.id === channelId)
  const targetBtn = tabRefs.value[index]
  if (targetBtn) {
    if (focusIndex !== undefined) {
      targetBtn.focus()
    }
    if (typeof targetBtn.scrollIntoView === 'function') {
      targetBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
}

const handleTabKeydown = (event: KeyboardEvent, currentIndex: number) => {
  const total = channels.value.length
  let nextIndex: number | null = null

  if (event.key === 'ArrowRight') {
    nextIndex = (currentIndex + 1) % total
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (currentIndex - 1 + total) % total
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = total - 1
  }

  if (nextIndex === null) return
  event.preventDefault()
  const target = channels.value[nextIndex]
  if (target) {
    selectChannel(target.id, nextIndex)
  }
}

watch(selectedChannel, (channelId) => {
  const index = channels.value.findIndex((c) => c.id === channelId)
  const targetBtn = tabRefs.value[index]
  if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
    targetBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
})

onMounted(() => {
  const scroller = tablistRef.value
  if (!scroller) return

  updateScrollBounds()
  scroller.addEventListener('scroll', updateScrollBounds, { passive: true })

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateScrollBounds)
    resizeObserver.observe(scroller)
  }
})

onBeforeUnmount(() => {
  tablistRef.value?.removeEventListener('scroll', updateScrollBounds)
  resizeObserver?.disconnect()
})
</script>

<template>
  <nav aria-label="Sélecteur de consoles" class="console-shelf-shell relative flex items-center gap-1.5">
    <button
      v-show="canScrollStart"
      type="button"
      class="shelf-arrow hidden h-10 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-dark-surface/90 text-base text-slate-200 backdrop-blur-sm transition-colors hover:border-neon-cyan hover:text-white sm:flex"
      aria-label="Faire défiler les consoles vers la gauche"
      @click="scrollShelf(-1)"
    >
      ‹
    </button>

    <div
      ref="tablistRef"
      role="tablist"
      aria-label="Choisir une console"
      class="console-shelf-scroller flex min-w-0 flex-1 items-stretch gap-2.5 overflow-x-auto px-1 py-2"
      :class="{
        'more-start': canScrollStart,
        'more-end': canScrollEnd,
      }"
    >
      <button
        v-for="(channel, index) in channels"
        :key="channel.id"
        :ref="
          (el) => {
            tabRefs[index] = el as HTMLButtonElement | null
          }
        "
        :id="`console-tab-${channel.id}`"
        type="button"
        role="tab"
        :aria-selected="selectedChannel === channel.id"
        :tabindex="selectedChannel === channel.id ? 0 : -1"
        class="console-tab group relative flex shrink-0 flex-col items-start justify-between rounded-xl border px-3 py-2.5 text-left transition-colors"
        :style="{
          '--tab-accent': channel.accentColor,
          '--tab-ambient': channel.ambientHex,
        }"
        @click="selectChannel(channel.id)"
        @keydown="handleTabKeydown($event, index)"
      >
        <div class="flex w-full items-center justify-between gap-2">
          <span class="font-mono text-[10px] tracking-wider text-slate-400">
            {{ channel.channelCode }}
          </span>
          <span
            v-if="(countsByChannel.get(channel.id) ?? 0) > 0"
            class="dynamic-accent-badge inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none"
            :style="{ '--badge-bg': channel.accentColor }"
          >
            {{ countsByChannel.get(channel.id) }}
          </span>
        </div>

        <div class="mt-1.5 flex items-center gap-2.5">
          <ConsoleIcon
            :system-id="channel.id"
            :accent-color="channel.accentColor"
            class="h-8 w-11 transition-transform duration-150 group-hover:scale-105"
          />
          <div class="min-w-0">
            <span class="block whitespace-nowrap text-xs font-semibold text-white">
              {{ channel.shortName }}
            </span>
            <span class="block whitespace-nowrap text-[11px] text-slate-400">
              {{ channel.id === 'all' ? 'Toutes' : channel.manufacturer }}
            </span>
          </div>
        </div>
      </button>
    </div>

    <button
      v-show="canScrollEnd"
      type="button"
      class="shelf-arrow hidden h-10 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-dark-surface/90 text-base text-slate-200 backdrop-blur-sm transition-colors hover:border-neon-cyan hover:text-white sm:flex"
      aria-label="Faire défiler les consoles vers la droite"
      @click="scrollShelf(1)"
    >
      ›
    </button>
  </nav>
</template>

<style scoped>
.console-shelf-scroller {
  scroll-snap-type: inline proximity;
  scroll-padding-inline: 2.5rem;
  scrollbar-width: none;
  --fade-size: 2.5rem;
  --fade-dir: right;
  --fade-start-pos: 0;
  --fade-end-pos: 100%;
  mask:
    linear-gradient(black, black) no-clip subtract,
    linear-gradient(to var(--fade-dir), black, transparent) var(--fade-start-pos) 0 /
      var(--fade-start) 100% no-repeat no-clip,
    linear-gradient(to var(--fade-dir), transparent, black) var(--fade-end-pos) 0 /
      var(--fade-end) 100% no-repeat no-clip;
}

.console-shelf-scroller::-webkit-scrollbar {
  display: none;
}

@supports (animation-timeline: scroll()) {
  .console-shelf-scroller {
    animation:
      shelf-reveal-start linear both,
      shelf-hide-end linear both;
    animation-timeline: scroll(self inline);
    animation-range:
      0 var(--fade-size),
      calc(100% - var(--fade-size)) 100%;
  }
}

.console-shelf-scroller.more-start {
  --fade-start: var(--fade-size);
}

.console-shelf-scroller.more-end {
  --fade-end: var(--fade-size);
}

@keyframes shelf-reveal-start {
  to {
    --fade-start: var(--fade-size);
  }
}

@keyframes shelf-hide-end {
  from {
    --fade-end: var(--fade-size);
  }
}

.console-tab {
  min-width: 7.75rem;
  scroll-snap-align: start;
  border-color: rgba(148, 163, 184, 0.22);
  background: linear-gradient(
    180deg var(--in-oklab),
    rgba(21, 29, 52, 0.85),
    rgba(11, 16, 32, 0.92)
  );
}

.console-tab:hover {
  border-color: color-mix(in oklab, var(--tab-accent) 60%, rgba(148, 163, 184, 0.35));
}

.console-tab[aria-selected="true"] {
  border-color: var(--tab-accent);
  background: linear-gradient(
    165deg var(--in-oklab),
    color-mix(in oklab, var(--tab-accent) 20%, rgba(18, 25, 45, 0.94)),
    color-mix(in oklab, var(--tab-ambient) 82%, #090d1a)
  );
  box-shadow:
    0 0 0 1px color-mix(in oklab, var(--tab-accent) 45%, transparent),
    0 10px 24px -10px color-mix(in oklab, var(--tab-accent) 55%, transparent);
}

/* Non-color-only structural indicator (WCAG 1.4.1 & Forced Colors safe) */
.console-tab[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0.65rem 0;
  border-block-end: 3px solid var(--tab-accent);
  border-radius: 2px 2px 0 0;
}
</style>
