<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import type { GamepadLayout } from '~/types/emulator'

interface ActionButtonSpec {
  id: string
  label: string
  retroButton: string
  tone: 'cyan' | 'magenta' | 'amber' | 'violet'
}

const props = withDefaults(
  defineProps<{
    layout: Exclude<GamepadLayout, 'dos'>
    mode: 'portrait' | 'landscape'
    accentColor?: string
    isFastForward?: boolean
    headerCollapsed?: boolean
  }>(),
  {
    accentColor: '#00fff5',
    isFastForward: false,
    headerCollapsed: false,
  },
)

const emit = defineEmits<{
  buttonChange: [button: string, pressed: boolean]
  quickSave: []
  quickLoad: []
  toggleFastForward: []
}>()

const dpadRef = ref<HTMLDivElement | null>(null)
const pressedButtons = reactive<Record<string, boolean>>({})
let activeDpadPointerId: number | null = null
const activeDirections = new Set<'up' | 'down' | 'left' | 'right'>()

const triggerHaptic = (ms = 8) => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms)
    } catch {
      // Ignore haptic errors
    }
  }
}

const setButtonState = (button: string, pressed: boolean) => {
  const prev = Boolean(pressedButtons[button])
  if (prev === pressed) return
  pressedButtons[button] = pressed
  if (pressed) triggerHaptic(8)
  emit('buttonChange', button, pressed)
}

const hasShoulders = computed(
  () =>
    props.layout === 'handheld-4' ||
    props.layout === 'snes-6' ||
    props.layout === 'sega-6' ||
    props.layout === 'ps1-10',
)

const hasDualShoulders = computed(() => props.layout === 'ps1-10')
const isDiamondLayout = computed(() => props.layout === 'snes-6' || props.layout === 'ps1-10')

const diamondLabels = computed(() =>
  props.layout === 'ps1-10'
    ? { x: '△', y: '□', a: '○', b: '✕' }
    : { x: 'X', y: 'Y', a: 'A', b: 'B' },
)

const faceButtons = computed<ActionButtonSpec[]>(() => {
  if (props.layout === 'snes-6') {
    return [
      { id: 'x', label: 'X', retroButton: 'x', tone: 'violet' },
      { id: 'y', label: 'Y', retroButton: 'y', tone: 'cyan' },
      { id: 'a', label: 'A', retroButton: 'a', tone: 'magenta' },
      { id: 'b', label: 'B', retroButton: 'b', tone: 'amber' },
    ]
  }
  if (props.layout === 'sega-6') {
    return [
      { id: 'x', label: 'X', retroButton: 'l', tone: 'violet' },
      { id: 'y', label: 'Y', retroButton: 'x', tone: 'cyan' },
      { id: 'z', label: 'Z', retroButton: 'r', tone: 'amber' },
      { id: 'a', label: 'A', retroButton: 'y', tone: 'cyan' },
      { id: 'b', label: 'B', retroButton: 'b', tone: 'magenta' },
      { id: 'c', label: 'C', retroButton: 'a', tone: 'amber' },
    ]
  }
  return [
    { id: 'b', label: 'B', retroButton: 'b', tone: 'cyan' },
    { id: 'a', label: 'A', retroButton: 'a', tone: 'magenta' },
  ]
})

const updateDirectionsFromPointer = (event: PointerEvent) => {
  const el = dpadRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const dx = event.clientX - cx
  const dy = event.clientY - cy
  const deadzone = Math.min(rect.width, rect.height) * 0.14

  const next = new Set<'up' | 'down' | 'left' | 'right'>()
  if (Math.hypot(dx, dy) >= deadzone) {
    const threshold = Math.min(rect.width, rect.height) * 0.12
    if (dx < -threshold) next.add('left')
    if (dx > threshold) next.add('right')
    if (dy < -threshold) next.add('up')
    if (dy > threshold) next.add('down')
  }

  for (const dir of ['up', 'down', 'left', 'right'] as const) {
    const shouldPress = next.has(dir)
    const wasPressed = activeDirections.has(dir)
    if (shouldPress && !wasPressed) {
      activeDirections.add(dir)
      setButtonState(dir, true)
    } else if (!shouldPress && wasPressed) {
      activeDirections.delete(dir)
      setButtonState(dir, false)
    }
  }
}

const releaseAllDirections = () => {
  activeDpadPointerId = null
  for (const dir of ['up', 'down', 'left', 'right'] as const) {
    if (activeDirections.has(dir)) {
      activeDirections.delete(dir)
      setButtonState(dir, false)
    }
  }
}

const handleDpadDown = (event: PointerEvent) => {
  event.preventDefault()
  activeDpadPointerId = event.pointerId
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  updateDirectionsFromPointer(event)
}

const handleDpadMove = (event: PointerEvent) => {
  if (activeDpadPointerId !== event.pointerId) return
  event.preventDefault()
  updateDirectionsFromPointer(event)
}

const handleDpadUp = (event: PointerEvent) => {
  if (activeDpadPointerId !== event.pointerId) return
  event.preventDefault()
  releaseAllDirections()
}

const handleButtonDown = (button: string, event: PointerEvent) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  setButtonState(button, true)
}

const handleButtonUp = (button: string, event?: PointerEvent) => {
  event?.preventDefault()
  setButtonState(button, false)
}

const toneClasses = (tone: ActionButtonSpec['tone'], active: boolean) => {
  if (tone === 'magenta') {
    return active
      ? 'border-neon-magenta bg-neon-magenta/45 text-white scale-95 shadow-lg shadow-neon-magenta/40'
      : 'border-neon-magenta/70 bg-neon-magenta/20 text-pink-100'
  }
  if (tone === 'amber') {
    return active
      ? 'border-amber-400 bg-amber-400/45 text-white scale-95 shadow-lg shadow-amber-400/40'
      : 'border-amber-400/70 bg-amber-400/20 text-amber-100'
  }
  if (tone === 'violet') {
    return active
      ? 'border-violet-400 bg-violet-400/45 text-white scale-95 shadow-lg shadow-violet-400/40'
      : 'border-violet-400/70 bg-violet-400/20 text-violet-100'
  }
  return active
    ? 'border-neon-cyan bg-neon-cyan/45 text-white scale-95 shadow-lg shadow-neon-cyan/40'
    : 'border-neon-cyan/70 bg-neon-cyan/20 text-cyan-100'
}

onBeforeUnmount(() => {
  releaseAllDirections()
  for (const key of Object.keys(pressedButtons)) {
    if (pressedButtons[key]) {
      setButtonState(key, false)
    }
  }
})
</script>

<template>
  <div
    class="virtual-gamepad select-none"
    :class="
      props.mode === 'portrait'
        ? 'flex flex-1 flex-col justify-between border-t border-neon-cyan/25 bg-dark-surface/95 px-4 pt-3'
        : 'pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3'
    "
    style="
      padding-bottom: max(0.85rem, env(safe-area-inset-bottom, 0px));
      padding-left: max(0.9rem, env(safe-area-inset-left, 0px));
      padding-right: max(0.9rem, env(safe-area-inset-right, 0px));
    "
    aria-label="Manette tactile"
  >
    <!-- Top shoulder & utility row -->
    <div class="flex items-center justify-between gap-2">
      <div
        v-if="hasShoulders"
        class="pointer-events-auto flex items-center gap-1.5"
        :class="props.mode === 'landscape' && props.headerCollapsed ? 'ml-12' : ''"
      >
        <button
          type="button"
          class="rounded-xl border px-4 py-2 font-pixel text-xs transition-transform sm:px-5"
          :class="
            pressedButtons.l
              ? 'scale-95 border-neon-cyan bg-neon-cyan/35 text-white'
              : 'border-slate-500/60 bg-dark/80 text-slate-200'
          "
          :aria-label="hasDualShoulders ? 'Gâchette L1' : 'Gâchette L'"
          @pointerdown="handleButtonDown('l', $event)"
          @pointerup="handleButtonUp('l', $event)"
          @pointercancel="handleButtonUp('l', $event)"
          @lostpointercapture="handleButtonUp('l')"
        >
          {{ hasDualShoulders ? 'L1' : 'L' }}
        </button>
        <button
          v-if="hasDualShoulders"
          type="button"
          class="rounded-xl border px-3 py-2 font-pixel text-[10px] transition-transform"
          :class="
            pressedButtons.l2
              ? 'scale-95 border-neon-magenta bg-neon-magenta/35 text-white'
              : 'border-slate-500/60 bg-dark/80 text-slate-300'
          "
          aria-label="Gâchette L2"
          @pointerdown="handleButtonDown('l2', $event)"
          @pointerup="handleButtonUp('l2', $event)"
          @pointercancel="handleButtonUp('l2', $event)"
          @lostpointercapture="handleButtonUp('l2')"
        >
          L2
        </button>
      </div>
      <div v-else />

      <div
        class="pointer-events-auto flex items-center gap-1.5"
        :class="
          props.mode === 'landscape'
            ? 'rounded-full border border-slate-600/50 bg-dark/55 px-2 py-1 backdrop-blur-sm'
            : ''
        "
      >
        <button
          type="button"
          class="rounded-lg border border-slate-600/70 bg-dark/80 font-medium text-slate-200 active:scale-95"
          :class="props.mode === 'landscape' ? 'min-h-0 px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'"
          aria-label="Sauvegarde rapide (Slot 1)"
          title="Sauvegarde rapide (Slot 1)"
          @click="emit('quickSave')"
        >
          💾 <span :class="props.mode === 'landscape' ? 'hidden sm:inline' : ''">Save</span>
        </button>
        <button
          type="button"
          class="rounded-lg border border-slate-600/70 bg-dark/80 font-medium text-slate-200 active:scale-95"
          :class="props.mode === 'landscape' ? 'min-h-0 px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'"
          aria-label="Charger sauvegarde rapide (Slot 1)"
          title="Charger sauvegarde rapide (Slot 1)"
          @click="emit('quickLoad')"
        >
          ↺ <span :class="props.mode === 'landscape' ? 'hidden sm:inline' : ''">Load</span>
        </button>
        <button
          type="button"
          class="rounded-lg border font-semibold active:scale-95"
          :class="[
            props.mode === 'landscape' ? 'min-h-0 px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs',
            props.isFastForward
              ? 'border-neon-magenta bg-neon-magenta/30 text-white'
              : 'border-slate-600/70 bg-dark/80 text-slate-200',
          ]"
          aria-label="Avance rapide"
          title="Avance rapide"
          @click="emit('toggleFastForward')"
        >
          ⏩ ×2
        </button>
      </div>

      <div v-if="hasShoulders" class="pointer-events-auto flex items-center gap-1.5">
        <button
          v-if="hasDualShoulders"
          type="button"
          class="rounded-xl border px-3 py-2 font-pixel text-[10px] transition-transform"
          :class="
            pressedButtons.r2
              ? 'scale-95 border-neon-magenta bg-neon-magenta/35 text-white'
              : 'border-slate-500/60 bg-dark/80 text-slate-300'
          "
          aria-label="Gâchette R2"
          @pointerdown="handleButtonDown('r2', $event)"
          @pointerup="handleButtonUp('r2', $event)"
          @pointercancel="handleButtonUp('r2', $event)"
          @lostpointercapture="handleButtonUp('r2')"
        >
          R2
        </button>
        <button
          type="button"
          class="rounded-xl border px-4 py-2 font-pixel text-xs transition-transform sm:px-5"
          :class="
            pressedButtons.r
              ? 'scale-95 border-neon-cyan bg-neon-cyan/35 text-white'
              : 'border-slate-500/60 bg-dark/80 text-slate-200'
          "
          :aria-label="hasDualShoulders ? 'Gâchette R1' : 'Gâchette R'"
          @pointerdown="handleButtonDown('r', $event)"
          @pointerup="handleButtonUp('r', $event)"
          @pointercancel="handleButtonUp('r', $event)"
          @lostpointercapture="handleButtonUp('r')"
        >
          {{ hasDualShoulders ? 'R1' : 'R' }}
        </button>
      </div>
      <div v-else />
    </div>

    <!-- Main thumb controls (D-Pad left, Action buttons right) -->
    <div class="my-auto flex items-center justify-between gap-4 py-2">
      <!-- Multi-touch draggable D-Pad -->
      <div
        ref="dpadRef"
        role="group"
        aria-label="Croix directionnelle"
        class="dpad-zone pointer-events-auto relative shrink-0 rounded-full border border-neon-cyan/30 shadow-inner shadow-black/80 backdrop-blur-sm"
        :class="
          props.mode === 'landscape'
            ? 'h-32 w-32 bg-dark/50 sm:h-36 sm:w-36'
            : 'h-36 w-36 bg-dark/75 sm:h-40 sm:w-40'
        "
        @pointerdown="handleDpadDown"
        @pointermove="handleDpadMove"
        @pointerup="handleDpadUp"
        @pointercancel="handleDpadUp"
        @lostpointercapture="releaseAllDirections"
      >
        <span
          class="dpad-arm dpad-up"
          :class="{ 'is-active': pressedButtons.up }"
          aria-hidden="true"
        >▲</span>
        <span
          class="dpad-arm dpad-down"
          :class="{ 'is-active': pressedButtons.down }"
          aria-hidden="true"
        >▼</span>
        <span
          class="dpad-arm dpad-left"
          :class="{ 'is-active': pressedButtons.left }"
          aria-hidden="true"
        >◀</span>
        <span
          class="dpad-arm dpad-right"
          :class="{ 'is-active': pressedButtons.right }"
          aria-hidden="true"
        >▶</span>
        <span class="dpad-center" aria-hidden="true" />
      </div>

      <!-- Adaptive Face Buttons -->
      <div
        class="pointer-events-auto shrink-0"
        :class="[
          isDiamondLayout
            ? 'grid grid-cols-3 grid-rows-3 place-items-center gap-1'
            : props.layout === 'sega-6'
              ? 'grid grid-cols-3 gap-2'
              : 'flex items-center gap-3',
        ]"
      >
        <template v-if="isDiamondLayout">
          <span aria-hidden="true" />
          <button
            type="button"
            class="face-btn"
            :class="toneClasses('violet', Boolean(pressedButtons.x))"
            :aria-label="`Bouton ${diamondLabels.x}`"
            @pointerdown="handleButtonDown('x', $event)"
            @pointerup="handleButtonUp('x', $event)"
            @pointercancel="handleButtonUp('x', $event)"
            @lostpointercapture="handleButtonUp('x')"
          >
            {{ diamondLabels.x }}
          </button>
          <span aria-hidden="true" />
          <button
            type="button"
            class="face-btn"
            :class="toneClasses('cyan', Boolean(pressedButtons.y))"
            :aria-label="`Bouton ${diamondLabels.y}`"
            @pointerdown="handleButtonDown('y', $event)"
            @pointerup="handleButtonUp('y', $event)"
            @pointercancel="handleButtonUp('y', $event)"
            @lostpointercapture="handleButtonUp('y')"
          >
            {{ diamondLabels.y }}
          </button>
          <span aria-hidden="true" />
          <button
            type="button"
            class="face-btn"
            :class="toneClasses('magenta', Boolean(pressedButtons.a))"
            :aria-label="`Bouton ${diamondLabels.a}`"
            @pointerdown="handleButtonDown('a', $event)"
            @pointerup="handleButtonUp('a', $event)"
            @pointercancel="handleButtonUp('a', $event)"
            @lostpointercapture="handleButtonUp('a')"
          >
            {{ diamondLabels.a }}
          </button>
          <span aria-hidden="true" />
          <button
            type="button"
            class="face-btn"
            :class="toneClasses('amber', Boolean(pressedButtons.b))"
            :aria-label="`Bouton ${diamondLabels.b}`"
            @pointerdown="handleButtonDown('b', $event)"
            @pointerup="handleButtonUp('b', $event)"
            @pointercancel="handleButtonUp('b', $event)"
            @lostpointercapture="handleButtonUp('b')"
          >
            {{ diamondLabels.b }}
          </button>
          <span aria-hidden="true" />
        </template>

        <template v-else>
          <button
            v-for="(btn, idx) in faceButtons"
            :key="btn.id"
            type="button"
            class="face-btn"
            :class="[
              toneClasses(btn.tone, Boolean(pressedButtons[btn.retroButton])),
              faceButtons.length === 2 && idx === 0 ? 'translate-y-3' : '',
              faceButtons.length === 2 && idx === 1 ? '-translate-y-2' : '',
            ]"
            :aria-label="`Bouton ${btn.label}`"
            @pointerdown="handleButtonDown(btn.retroButton, $event)"
            @pointerup="handleButtonUp(btn.retroButton, $event)"
            @pointercancel="handleButtonUp(btn.retroButton, $event)"
            @lostpointercapture="handleButtonUp(btn.retroButton)"
          >
            {{ btn.label }}
          </button>
        </template>
      </div>
    </div>

    <!-- Select / Start pill row -->
    <div class="pointer-events-auto flex items-center justify-center gap-6 pb-1">
      <button
        type="button"
        class="rounded-full border px-5 py-1.5 font-pixel text-[10px] tracking-wider transition-transform"
        :class="
          pressedButtons.select
            ? 'scale-95 border-neon-cyan bg-neon-cyan/35 text-white'
            : 'border-slate-600/80 bg-dark/80 text-slate-300'
        "
        aria-label="Select"
        @pointerdown="handleButtonDown('select', $event)"
        @pointerup="handleButtonUp('select', $event)"
        @pointercancel="handleButtonUp('select', $event)"
        @lostpointercapture="handleButtonUp('select')"
      >
        SELECT
      </button>

      <button
        type="button"
        class="rounded-full border px-5 py-1.5 font-pixel text-[10px] tracking-wider transition-transform"
        :class="
          pressedButtons.start
            ? 'scale-95 border-neon-magenta bg-neon-magenta/35 text-white'
            : 'border-slate-600/80 bg-dark/80 text-slate-300'
        "
        aria-label="Start"
        @pointerdown="handleButtonDown('start', $event)"
        @pointerup="handleButtonUp('start', $event)"
        @pointercancel="handleButtonUp('start', $event)"
        @lostpointercapture="handleButtonUp('start')"
      >
        START
      </button>
    </div>
  </div>
</template>

<style scoped>
.virtual-gamepad,
.dpad-zone,
.face-btn {
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}

.dpad-arm {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34%;
  height: 34%;
  border-radius: 0.5rem;
  border: 1px solid rgba(0, 255, 245, 0.35);
  background: rgba(22, 33, 62, 0.92);
  color: #67e8f9;
  font-size: 0.75rem;
  pointer-events: none;
  transition: background-color 80ms ease, border-color 80ms ease;
}

.dpad-arm.is-active {
  background: rgba(0, 255, 245, 0.4);
  border-color: #00fff5;
  color: #ffffff;
}

.dpad-up {
  top: 6%;
  left: 33%;
}
.dpad-down {
  bottom: 6%;
  left: 33%;
}
.dpad-left {
  left: 6%;
  top: 33%;
}
.dpad-right {
  right: 6%;
  top: 33%;
}

.dpad-center {
  position: absolute;
  top: 36%;
  left: 36%;
  width: 28%;
  height: 28%;
  border-radius: 9999px;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(0, 255, 245, 0.25);
  pointer-events: none;
}

.face-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3.25rem;
  height: 3.25rem;
  border-radius: 9999px;
  border-width: 2px;
  font-family: "Press Start 2P", monospace;
  font-size: 0.8rem;
  font-weight: 700;
  backdrop-filter: blur(4px);
  transition: transform 80ms ease, background-color 80ms ease, box-shadow 80ms ease;
}
</style>
