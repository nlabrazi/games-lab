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

const countsByChannel = computed(() => {
  const map = new Map<ChannelId, number>()
  map.set('all', props.games.length)
  for (const game of props.games) {
    map.set(game.systemId, (map.get(game.systemId) ?? 0) + 1)
  }
  return map
})

// Show "Tous" plus only the systems currently present in the library (plus the active selection if any)
const visibleChannels = computed<readonly ChannelTheme[]>(() => {
  const activeSystems = SYSTEMS.filter(
    (sys) => (countsByChannel.value.get(sys.id) ?? 0) > 0 || selectedChannel.value === sys.id,
  )
  return [ALL_CHANNEL_THEME, ...activeSystems]
})

const updateScrollBounds = () => {
  const scroller = tablistRef.value
  if (!scroller) return
  const maxScroll = scroller.scrollWidth - scroller.clientWidth
  canScrollStart.value = scroller.scrollLeft > 4
  canScrollEnd.value = maxScroll > 4 && scroller.scrollLeft < maxScroll - 4
}

const selectChannel = (channelId: ChannelId, focusIndex?: number) => {
  selectedChannel.value = channelId
  const index = focusIndex ?? visibleChannels.value.findIndex((c) => c.id === channelId)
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
  const total = visibleChannels.value.length
  let nextIndex: number | null = null

  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % total
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + total) % total
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = total - 1

  if (nextIndex === null) return
  event.preventDefault()
  const target = visibleChannels.value[nextIndex]
  if (target) {
    selectChannel(target.id, nextIndex)
  }
}

watch(selectedChannel, (channelId) => {
  const index = visibleChannels.value.findIndex((c) => c.id === channelId)
  const targetBtn = tabRefs.value[index]
  if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
    targetBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
})

watch(visibleChannels, () => {
  updateScrollBounds()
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
  <nav aria-label="Filtrer par console" class="min-w-0 flex-1">
    <div
      ref="tablistRef"
      role="tablist"
      aria-label="Filtrer par console"
      class="console-filter-scroller flex items-center gap-1.5 overflow-x-auto py-0.5"
      :class="{
        'more-start': canScrollStart,
        'more-end': canScrollEnd,
      }"
    >
      <button
        v-for="(channel, index) in visibleChannels"
        :key="channel.id"
        :id="`console-tab-${channel.id}`"
        :ref="
          (el) => {
            tabRefs[index] = el as HTMLButtonElement | null
          }
        "
        type="button"
        role="tab"
        :aria-selected="selectedChannel === channel.id"
        :tabindex="selectedChannel === channel.id ? 0 : -1"
        class="console-pill relative inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
        :style="{ '--tab-accent': channel.accentColor }"
        @click="selectChannel(channel.id)"
        @keydown="handleTabKeydown($event, index)"
      >
        <span
          v-if="channel.id !== 'all'"
          class="h-2 w-2 rounded-full"
          :style="{ backgroundColor: channel.accentColor }"
          aria-hidden="true"
        />
        <span>{{ channel.shortName }}</span>
        <span
          v-if="(countsByChannel.get(channel.id) ?? 0) > 0"
          class="font-mono text-[11px] opacity-70"
        >
          {{ countsByChannel.get(channel.id) }}
        </span>
      </button>
    </div>
  </nav>
</template>

<style scoped>
.console-filter-scroller {
  scroll-snap-type: inline proximity;
  scrollbar-width: none;
  --fade-size: 2rem;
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

.console-filter-scroller::-webkit-scrollbar {
  display: none;
}

@supports (animation-timeline: scroll()) {
  .console-filter-scroller {
    animation:
      pill-reveal-start linear both,
      pill-hide-end linear both;
    animation-timeline: scroll(self inline);
    animation-range:
      0 var(--fade-size),
      calc(100% - var(--fade-size)) 100%;
  }
}

.console-filter-scroller.more-start {
  --fade-start: var(--fade-size);
}

.console-filter-scroller.more-end {
  --fade-end: var(--fade-size);
}

@keyframes pill-reveal-start {
  to {
    --fade-start: var(--fade-size);
  }
}

@keyframes pill-hide-end {
  from {
    --fade-end: var(--fade-size);
  }
}

.console-pill {
  scroll-snap-align: start;
  border-color: rgba(148, 163, 184, 0.22);
  background-color: rgba(16, 23, 43, 0.78);
  color: #cbd5e1;
}

.console-pill:hover {
  border-color: color-mix(in oklab, var(--tab-accent) 55%, rgba(148, 163, 184, 0.35));
  color: #ffffff;
}

.console-pill[aria-selected="true"] {
  border-color: var(--tab-accent);
  background-color: color-mix(in oklab, var(--tab-accent) 16%, rgba(16, 23, 43, 0.94));
  color: #ffffff;
}

/* Non-color-only indicator for WCAG 1.4.1 / Forced Colors */
.console-pill[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0.5rem 0;
  border-block-end: 2px solid var(--tab-accent);
  border-radius: 2px 2px 0 0;
}
</style>
