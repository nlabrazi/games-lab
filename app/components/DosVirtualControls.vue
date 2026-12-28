<script setup lang="ts">
import { onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { DosCustomShortcut, DosMouseMode } from '~/types/emulator'
import { DOS_DIRECT_TAP_MAX_DURATION_MS, DOS_DIRECT_TAP_MAX_MOVE_PX } from '~/utils/dos-mouse'
import { DOS_PROMPT_SENTINEL } from '~/utils/dos-zip'

interface DosKeySpec {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
  accent?: 'cyan' | 'magenta' | 'amber'
}

const props = withDefaults(
  defineProps<{
    mode?: 'portrait' | 'landscape'
    customShortcuts?: DosCustomShortcut[]
    executables?: string[]
    activeExecutable?: string
  }>(),
  {
    mode: 'portrait',
    customShortcuts: () => [],
    executables: () => [],
    activeExecutable: '',
  },
)

const rightClickArmed = defineModel<boolean>('rightClickArmed', { default: false })
const mouseMode = defineModel<DosMouseMode>('mouseMode', { default: 'direct' })

const emit = defineEmits<{
  sendKey: [keyCode: number, pressed: boolean]
  mouseMove: [dx: number, dy: number]
  mousePoint: [clientX: number, clientY: number]
  mouseTapAt: [clientX: number, clientY: number, button: 0 | 1, heldMs: number]
  mouseClick: [button: 0 | 1]
  mouseButton: [button: 0 | 1, pressed: boolean]
  updateShortcuts: [shortcuts: DosCustomShortcut[]]
  changeExecutable: [executable: string]
}>()

const activeTab = ref<'direct' | 'trackpad' | 'pad' | 'custom'>(mouseMode.value)
const padPreset = ref<'rpg' | 'action'>('rpg')
const sensitivity = ref<1 | 1.5 | 2>(1.5)
const dragHeld = ref(false)
const landscapeBarCollapsed = ref(false)
const activeKeys = reactive<Record<string, boolean>>({})
const hiddenKeyboardInput = ref<HTMLInputElement | null>(null)
const isEditingCustom = ref(false)
const newShortcutKey = ref('F5')
const newShortcutLabel = ref('')
const tapRipple = ref<{ id: number; x: number; y: number; button: 0 | 1 } | null>(null)

let tapRippleTimer: ReturnType<typeof setTimeout> | null = null
let tapRippleSeq = 0

watch(mouseMode, (next) => {
  if (activeTab.value === 'direct' || activeTab.value === 'trackpad') {
    activeTab.value = next
  }
})

const selectMouseTab = (mode: DosMouseMode) => {
  activeTab.value = mode
  mouseMode.value = mode
}

// Trackpad pointer state
const activePointers = new Map<number, { x: number; y: number }>()
let gestureStartTime = 0
let gestureMovedPx = 0
let maxSimultaneousPointers = 0

// Direct tap-to-click pointer state
const directPointers = new Map<number, { x: number; y: number }>()
let directStartTime = 0
let directMovedPx = 0
let directMaxPointers = 0
let directLastPoint = { x: 0, y: 0 }

const UP_KEY: DosKeySpec = { id: 'up', label: '▲', keyCode: 38, key: 'ArrowUp', code: 'ArrowUp' }
const LEFT_KEY: DosKeySpec = {
  id: 'left',
  label: '◀',
  keyCode: 37,
  key: 'ArrowLeft',
  code: 'ArrowLeft',
}
const DOWN_KEY: DosKeySpec = {
  id: 'down',
  label: '▼',
  keyCode: 40,
  key: 'ArrowDown',
  code: 'ArrowDown',
}
const RIGHT_KEY: DosKeySpec = {
  id: 'right',
  label: '▶',
  keyCode: 39,
  key: 'ArrowRight',
  code: 'ArrowRight',
}
const dpadKeys: DosKeySpec[] = [UP_KEY, LEFT_KEY, DOWN_KEY, RIGHT_KEY]

const ESC_KEY: DosKeySpec = {
  id: 'esc',
  label: 'Échap',
  keyCode: 27,
  key: 'Escape',
  code: 'Escape',
}
const ENTER_KEY: DosKeySpec = {
  id: 'enter',
  label: 'Entrée',
  keyCode: 13,
  key: 'Enter',
  code: 'Enter',
  accent: 'cyan',
}

const profiles: Record<'rpg' | 'action', DosKeySpec[]> = {
  rpg: [
    { id: 'space', label: 'Espace', keyCode: 32, key: ' ', code: 'Space', accent: 'magenta' },
    ENTER_KEY,
    ESC_KEY,
    { id: 'tab', label: 'Tab', keyCode: 9, key: 'Tab', code: 'Tab', accent: 'amber' },
  ],
  action: [
    {
      id: 'ctrl',
      label: 'Ctrl',
      keyCode: 17,
      key: 'Control',
      code: 'ControlLeft',
      accent: 'magenta',
    },
    { id: 'alt', label: 'Alt', keyCode: 18, key: 'Alt', code: 'AltLeft', accent: 'cyan' },
    { id: 'space', label: 'Espace', keyCode: 32, key: ' ', code: 'Space', accent: 'amber' },
    { id: 'enter', label: 'Entrée', keyCode: 13, key: 'Enter', code: 'Enter' },
  ],
}

const SHORTCUT_KEY_OPTIONS: Array<{ label: string; keyCode: number; key: string; code: string }> = [
  { label: 'Échap', keyCode: 27, key: 'Escape', code: 'Escape' },
  { label: 'Entrée', keyCode: 13, key: 'Enter', code: 'Enter' },
  { label: 'Espace', keyCode: 32, key: ' ', code: 'Space' },
  { label: 'Tab', keyCode: 9, key: 'Tab', code: 'Tab' },
  { label: 'Ctrl', keyCode: 17, key: 'Control', code: 'ControlLeft' },
  { label: 'Alt', keyCode: 18, key: 'Alt', code: 'AltLeft' },
  { label: 'Shift', keyCode: 16, key: 'Shift', code: 'ShiftLeft' },
  { label: 'F1', keyCode: 112, key: 'F1', code: 'F1' },
  { label: 'F2', keyCode: 113, key: 'F2', code: 'F2' },
  { label: 'F5', keyCode: 116, key: 'F5', code: 'F5' },
  { label: 'F9', keyCode: 120, key: 'F9', code: 'F9' },
  { label: 'F10', keyCode: 121, key: 'F10', code: 'F10' },
  { label: 'I', keyCode: 73, key: 'i', code: 'KeyI' },
  { label: 'M', keyCode: 77, key: 'm', code: 'KeyM' },
  { label: 'R', keyCode: 82, key: 'r', code: 'KeyR' },
  { label: 'S', keyCode: 83, key: 's', code: 'KeyS' },
  { label: 'Y', keyCode: 89, key: 'y', code: 'KeyY' },
  { label: 'N', keyCode: 78, key: 'n', code: 'KeyN' },
  { label: '1', keyCode: 49, key: '1', code: 'Digit1' },
  { label: '2', keyCode: 50, key: '2', code: 'Digit2' },
  { label: '3', keyCode: 51, key: '3', code: 'Digit3' },
  { label: '4', keyCode: 52, key: '4', code: 'Digit4' },
]

const triggerHaptic = (ms = 6) => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms)
    } catch {
      // Ignore haptic errors
    }
  }
}

const dispatchKey = (
  spec: Pick<DosKeySpec, 'id' | 'keyCode' | 'key' | 'code'>,
  pressed: boolean,
) => {
  activeKeys[spec.id] = pressed
  emit('sendKey', spec.keyCode, pressed)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new KeyboardEvent(pressed ? 'keydown' : 'keyup', {
        bubbles: true,
        cancelable: true,
        keyCode: spec.keyCode,
        which: spec.keyCode,
        key: spec.key,
        code: spec.code,
      }),
    )
  }
}

const pressKey = (
  spec: Pick<DosKeySpec, 'id' | 'keyCode' | 'key' | 'code'>,
  event: PointerEvent,
) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  triggerHaptic(6)
  dispatchKey(spec, true)
}

const releaseKey = (
  spec: Pick<DosKeySpec, 'id' | 'keyCode' | 'key' | 'code'>,
  event?: PointerEvent,
) => {
  event?.preventDefault()
  if (activeKeys[spec.id]) {
    dispatchKey(spec, false)
  }
}

const handleTrackpadDown = (event: PointerEvent) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  if (activePointers.size === 0) {
    gestureStartTime = performance.now()
    gestureMovedPx = 0
    maxSimultaneousPointers = 0
  }
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  maxSimultaneousPointers = Math.max(maxSimultaneousPointers, activePointers.size)
}

const handleTrackpadMove = (event: PointerEvent) => {
  const prev = activePointers.get(event.pointerId)
  if (!prev) return
  event.preventDefault()

  const dxPx = event.clientX - prev.x
  const dyPx = event.clientY - prev.y
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  gestureMovedPx += Math.hypot(dxPx, dyPx)

  if (activePointers.size === 1) {
    const el = event.currentTarget as HTMLElement | null
    const width = Math.max(180, el?.clientWidth ?? 300)
    const height = Math.max(110, el?.clientHeight ?? 140)
    // Match 4:3 game aspect ratio so horizontal and vertical thumb speed feel uniform
    const spanX =
      props.mode === 'landscape'
        ? Math.max(240, Math.min(width, height * 1.45))
        : Math.max(220, width)
    const spanY = spanX * 0.75
    emit('mouseMove', (dxPx / spanX) * sensitivity.value, (dyPx / spanY) * sensitivity.value)
  }
}

const handleTrackpadUp = (event: PointerEvent) => {
  if (!activePointers.has(event.pointerId)) return
  event.preventDefault()
  activePointers.delete(event.pointerId)

  if (activePointers.size === 0) {
    const elapsed = performance.now() - gestureStartTime
    const isTap = elapsed < 260 && gestureMovedPx < 14
    if (isTap) {
      triggerHaptic(6)
      if (maxSimultaneousPointers >= 2) {
        emit('mouseClick', 1)
      } else {
        if (dragHeld.value) {
          dragHeld.value = false
        }
        emit('mouseClick', rightClickArmed.value ? 1 : 0)
        if (rightClickArmed.value) rightClickArmed.value = false
      }
    }
  }
}

const showTapRipple = (
  surface: HTMLElement | null,
  clientX: number,
  clientY: number,
  button: 0 | 1,
) => {
  if (!surface) return
  const rect = surface.getBoundingClientRect()
  tapRippleSeq += 1
  tapRipple.value = {
    id: tapRippleSeq,
    x: clientX - rect.left,
    y: clientY - rect.top,
    button,
  }
  if (tapRippleTimer) clearTimeout(tapRippleTimer)
  tapRippleTimer = setTimeout(() => {
    tapRipple.value = null
    tapRippleTimer = null
  }, 260)
}

const handleDirectDown = (event: PointerEvent) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  if (directPointers.size === 0) {
    directStartTime = performance.now()
    directMovedPx = 0
    directMaxPointers = 0
    directLastPoint = { x: event.clientX, y: event.clientY }
    emit('mousePoint', event.clientX, event.clientY)
  }
  directPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  directMaxPointers = Math.max(directMaxPointers, directPointers.size)
}

const handleDirectMove = (event: PointerEvent) => {
  const prev = directPointers.get(event.pointerId)
  if (!prev) return
  event.preventDefault()

  const dxPx = event.clientX - prev.x
  const dyPx = event.clientY - prev.y
  directPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  directMovedPx += Math.hypot(dxPx, dyPx)

  if (directPointers.size === 1) {
    directLastPoint = { x: event.clientX, y: event.clientY }
    emit('mousePoint', event.clientX, event.clientY)
  }
}

const handleDirectUp = (event: PointerEvent) => {
  if (!directPointers.has(event.pointerId)) return
  event.preventDefault()
  directPointers.delete(event.pointerId)

  if (directPointers.size === 0 && event.type === 'pointerup') {
    const elapsed = performance.now() - directStartTime
    const isTap =
      elapsed < DOS_DIRECT_TAP_MAX_DURATION_MS && directMovedPx < DOS_DIRECT_TAP_MAX_MOVE_PX
    if (isTap) {
      const button: 0 | 1 = directMaxPointers >= 2 || rightClickArmed.value ? 1 : 0
      if (rightClickArmed.value && button === 1) {
        rightClickArmed.value = false
      }
      if (dragHeld.value && button === 0) {
        dragHeld.value = false
      }
      triggerHaptic(6)
      showTapRipple(
        event.currentTarget as HTMLElement | null,
        directLastPoint.x,
        directLastPoint.y,
        button,
      )
      emit('mouseTapAt', directLastPoint.x, directLastPoint.y, button, elapsed)
    }
  }
}

const toggleDragHold = () => {
  dragHeld.value = !dragHeld.value
  triggerHaptic(8)
  emit('mouseButton', 0, dragHeld.value)
}

const cycleSensitivity = () => {
  sensitivity.value = sensitivity.value === 1 ? 1.5 : sensitivity.value === 1.5 ? 2 : 1
}

const openMobileKeyboard = () => {
  hiddenKeyboardInput.value?.focus()
}

const handleVirtualInput = (event: Event) => {
  const input = event.target as HTMLInputElement | null
  if (!input?.value) return
  const lastChar = input.value.slice(-1)
  input.value = ''
  const upper = lastChar.toUpperCase()
  const code = upper.charCodeAt(0)
  const spec: DosKeySpec = {
    id: `char-${code}`,
    label: lastChar,
    keyCode: code,
    key: lastChar,
    code: `Key${upper}`,
  }
  dispatchKey(spec, true)
  setTimeout(() => dispatchKey(spec, false), 45)
}

const addCustomShortcut = () => {
  const found = SHORTCUT_KEY_OPTIONS.find((item) => item.label === newShortcutKey.value)
  if (!found) return
  const customLabel = newShortcutLabel.value.trim().slice(0, 14) || found.label
  const next: DosCustomShortcut[] = [
    ...props.customShortcuts,
    {
      id: `custom-${found.code}-${Date.now()}`,
      label: customLabel,
      keyCode: found.keyCode,
      key: found.key,
      code: found.code,
    },
  ]
  emit('updateShortcuts', next)
  newShortcutLabel.value = ''
}

const removeCustomShortcut = (id: string) => {
  emit(
    'updateShortcuts',
    props.customShortcuts.filter((item) => item.id !== id),
  )
}

const handleExecutableSelect = (event: Event) => {
  const select = event.target
  if (!(select instanceof HTMLSelectElement) || !select.value) return
  emit('changeExecutable', select.value)
}

onBeforeUnmount(() => {
  if (tapRippleTimer) {
    clearTimeout(tapRippleTimer)
    tapRippleTimer = null
  }
  if (dragHeld.value) {
    emit('mouseButton', 0, false)
    dragHeld.value = false
  }
  for (const spec of [...dpadKeys, ...profiles.rpg, ...profiles.action, ...props.customShortcuts]) {
    if (activeKeys[spec.id]) {
      dispatchKey(spec, false)
    }
  }
})
</script>

<template>
  <!-- LANDSCAPE OVERLAY: full-screen game with transparent trackpad & compact collapsible bar -->
  <div
    v-if="props.mode === 'landscape'"
    class="dos-controls pointer-events-none absolute inset-0 z-20 flex flex-col justify-end select-none"
    style="
      padding-bottom: max(0.5rem, env(safe-area-inset-bottom, 0px));
      padding-left: max(0.65rem, env(safe-area-inset-left, 0px));
      padding-right: max(0.65rem, env(safe-area-inset-right, 0px));
    "
    aria-label="Contrôles tactiles MS-DOS"
  >
    <input
      ref="hiddenKeyboardInput"
      type="text"
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      class="sr-only"
      aria-label="Saisie clavier virtuel MS-DOS"
      @input="handleVirtualInput"
    />

    <!-- Full-screen transparent direct tap-to-click surface over the game -->
    <div
      v-if="activeTab === 'direct'"
      role="application"
      aria-label="Écran tactile direct MS-DOS"
      class="direct-surface pointer-events-auto absolute inset-0 z-0"
      @pointerdown="handleDirectDown"
      @pointermove="handleDirectMove"
      @pointerup="handleDirectUp"
      @pointercancel="handleDirectUp"
    >
      <span
        v-if="tapRipple"
        :key="tapRipple.id"
        class="direct-tap-ripple pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
        :class="
          tapRipple.button === 1
            ? 'border-amber-300 bg-amber-400/25'
            : 'border-neon-cyan bg-neon-cyan/25'
        "
        :style="{ left: `${tapRipple.x}px`, top: `${tapRipple.y}px` }"
        aria-hidden="true"
      />
    </div>

    <!-- Full-screen transparent relative trackpad over the game -->
    <div
      v-if="activeTab === 'trackpad'"
      role="application"
      aria-label="Trackpad tactile relatif MS-DOS"
      class="trackpad-surface pointer-events-auto absolute inset-0 z-0"
      @pointerdown="handleTrackpadDown"
      @pointermove="handleTrackpadMove"
      @pointerup="handleTrackpadUp"
      @pointercancel="handleTrackpadUp"
    />

    <!-- Floating directional pad overlay (landscape Pad mode) -->
    <div
      v-if="activeTab === 'pad'"
      class="pointer-events-none relative z-10 my-auto flex items-center justify-between px-2"
    >
      <div class="pointer-events-auto grid grid-cols-3 gap-1.5 rounded-2xl bg-dark/55 p-2 backdrop-blur-sm">
        <span aria-hidden="true" />
        <button
          type="button"
          class="dos-key"
          :class="{ 'is-active': activeKeys.up }"
          aria-label="Flèche Haut"
          @pointerdown="pressKey(UP_KEY, $event)"
          @pointerup="releaseKey(UP_KEY, $event)"
          @pointercancel="releaseKey(UP_KEY, $event)"
          @lostpointercapture="releaseKey(UP_KEY)"
        >
          ▲
        </button>
        <span aria-hidden="true" />
        <button
          type="button"
          class="dos-key"
          :class="{ 'is-active': activeKeys.left }"
          aria-label="Flèche Gauche"
          @pointerdown="pressKey(LEFT_KEY, $event)"
          @pointerup="releaseKey(LEFT_KEY, $event)"
          @pointercancel="releaseKey(LEFT_KEY, $event)"
          @lostpointercapture="releaseKey(LEFT_KEY)"
        >
          ◀
        </button>
        <button
          type="button"
          class="dos-key"
          :class="{ 'is-active': activeKeys.down }"
          aria-label="Flèche Bas"
          @pointerdown="pressKey(DOWN_KEY, $event)"
          @pointerup="releaseKey(DOWN_KEY, $event)"
          @pointercancel="releaseKey(DOWN_KEY, $event)"
          @lostpointercapture="releaseKey(DOWN_KEY)"
        >
          ▼
        </button>
        <button
          type="button"
          class="dos-key"
          :class="{ 'is-active': activeKeys.right }"
          aria-label="Flèche Droite"
          @pointerdown="pressKey(RIGHT_KEY, $event)"
          @pointerup="releaseKey(RIGHT_KEY, $event)"
          @pointercancel="releaseKey(RIGHT_KEY, $event)"
          @lostpointercapture="releaseKey(RIGHT_KEY)"
        >
          ▶
        </button>
      </div>

      <div class="pointer-events-auto grid grid-cols-2 gap-1.5 rounded-2xl bg-dark/55 p-2 backdrop-blur-sm">
        <button
          v-for="spec in profiles[padPreset]"
          :key="spec.id"
          type="button"
          class="dos-action-key"
          :class="[
            activeKeys[spec.id] ? 'is-active' : '',
            spec.accent === 'magenta'
              ? 'border-neon-magenta/60 text-pink-100'
              : spec.accent === 'amber'
                ? 'border-amber-400/60 text-amber-100'
                : 'border-neon-cyan/50 text-cyan-100',
          ]"
          @pointerdown="pressKey(spec, $event)"
          @pointerup="releaseKey(spec, $event)"
          @pointercancel="releaseKey(spec, $event)"
          @lostpointercapture="releaseKey(spec)"
        >
          {{ spec.label }}
        </button>
      </div>
    </div>

    <!-- Floating custom shortcuts overlay (landscape Perso mode) -->
    <div
      v-if="activeTab === 'custom' && !landscapeBarCollapsed"
      class="pointer-events-auto relative z-10 mx-auto mb-1.5 flex max-w-xl flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-dark/80 px-2.5 py-2 backdrop-blur-sm"
    >
      <div
        v-for="shortcut in props.customShortcuts"
        :key="shortcut.id"
        class="inline-flex items-center overflow-hidden rounded-lg border border-neon-cyan/50 bg-dark"
      >
        <button
          type="button"
          class="min-h-0 px-2.5 py-1.5 text-xs font-semibold text-cyan-100"
          :class="{ 'bg-neon-cyan/35 text-white': activeKeys[shortcut.id] }"
          @pointerdown="pressKey(shortcut, $event)"
          @pointerup="releaseKey(shortcut, $event)"
          @pointercancel="releaseKey(shortcut, $event)"
          @lostpointercapture="releaseKey(shortcut)"
        >
          {{ shortcut.label }}
        </button>
        <button
          v-if="isEditingCustom"
          type="button"
          class="min-h-0 border-l border-slate-700 px-2 py-1.5 text-xs text-rose-300"
          :aria-label="`Supprimer le raccourci ${shortcut.label}`"
          @click="removeCustomShortcut(shortcut.id)"
        >
          ✕
        </button>
      </div>

      <span v-if="props.customShortcuts.length === 0" class="text-[11px] text-slate-300">
        Aucun raccourci — ajoute F5, I, M…
      </span>

      <button
        type="button"
        class="min-h-0 rounded-lg border border-slate-600/80 bg-dark px-2 py-1 text-[11px] text-slate-200"
        @click="isEditingCustom = !isEditingCustom"
      >
        {{ isEditingCustom ? 'OK' : '✎' }}
      </button>

      <form
        v-if="isEditingCustom || props.customShortcuts.length === 0"
        class="flex w-full flex-wrap items-center justify-center gap-1.5 pt-1"
        @submit.prevent="addCustomShortcut"
      >
        <select
          v-model="newShortcutKey"
          aria-label="Touche DOS à ajouter"
          class="min-h-0 rounded-lg border border-slate-600/80 bg-dark px-2 py-1 text-xs text-white"
        >
          <option v-for="opt in SHORTCUT_KEY_OPTIONS" :key="opt.code" :value="opt.label">
            {{ opt.label }}
          </option>
        </select>
        <input
          v-model="newShortcutLabel"
          type="text"
          maxlength="14"
          placeholder="Libellé"
          aria-label="Libellé du raccourci"
          class="min-h-0 w-28 rounded-lg border border-slate-600/80 bg-dark px-2 py-1 text-xs text-white placeholder:text-slate-500"
        />
        <button type="submit" class="retro-btn-primary min-h-0 px-2.5 py-1 text-xs">+ Ajouter</button>
      </form>
    </div>

    <!-- Compact floating pill bar at bottom of landscape screen -->
    <div class="relative z-10 flex items-center justify-center">
      <button
        v-if="landscapeBarCollapsed"
        type="button"
        aria-label="Afficher la barre DOS"
        class="pointer-events-auto min-h-0 rounded-full border border-neon-cyan/40 bg-dark/75 px-3 py-1 text-[11px] font-medium text-neon-cyan shadow-lg backdrop-blur-sm"
        @click="landscapeBarCollapsed = false"
      >
        ▲ {{ activeTab === 'trackpad' ? 'Trackpad' : activeTab === 'direct' ? 'Direct' : activeTab === 'pad' ? 'Pad' : 'Perso' }}
      </button>

      <div
        v-else
        class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-neon-cyan/30 bg-dark/78 px-2 py-1 shadow-xl backdrop-blur-md"
      >
        <button
          type="button"
          class="min-h-0 rounded-full px-2 py-1 text-[11px] font-medium"
          :class="activeTab === 'direct' ? 'bg-neon-cyan/25 text-neon-cyan' : 'text-slate-300'"
          @click="selectMouseTab('direct')"
        >
          Direct
        </button>
        <button
          type="button"
          class="min-h-0 rounded-full px-2 py-1 text-[11px] font-medium"
          :class="activeTab === 'trackpad' ? 'bg-neon-cyan/25 text-neon-cyan' : 'text-slate-300'"
          @click="selectMouseTab('trackpad')"
        >
          Trackpad
        </button>
        <button
          type="button"
          class="min-h-0 rounded-full px-2 py-1 text-[11px] font-medium"
          :class="activeTab === 'pad' ? 'bg-neon-cyan/25 text-neon-cyan' : 'text-slate-300'"
          @click="activeTab = 'pad'"
        >
          Pad
        </button>
        <button
          type="button"
          class="min-h-0 rounded-full px-2 py-1 text-[11px] font-medium"
          :class="activeTab === 'custom' ? 'bg-neon-cyan/25 text-neon-cyan' : 'text-slate-300'"
          @click="activeTab = 'custom'"
        >
          Perso
        </button>

        <span class="mx-0.5 h-3.5 w-px bg-slate-700" aria-hidden="true" />

        <template v-if="activeTab === 'trackpad' || activeTab === 'direct'">
          <button
            type="button"
            class="min-h-0 rounded-full border px-2 py-1 text-[11px] font-medium"
            :class="
              rightClickArmed
                ? 'border-amber-400 bg-amber-500/30 text-amber-100'
                : 'border-slate-600/80 bg-dark/80 text-slate-200'
            "
            @click="rightClickArmed = !rightClickArmed"
          >
            {{ rightClickArmed ? 'Clic D ●' : 'Clic D' }}
          </button>

          <button
            type="button"
            class="min-h-0 rounded-full border px-2 py-1 text-[11px] font-medium"
            :class="
              dragHeld
                ? 'border-neon-magenta bg-neon-magenta/30 text-white'
                : 'border-slate-600/80 bg-dark/80 text-slate-200'
            "
            :aria-pressed="dragHeld"
            @click="toggleDragHold"
          >
            Drag
          </button>

          <button
            v-if="activeTab === 'trackpad'"
            type="button"
            class="min-h-0 rounded-full border border-slate-600/80 bg-dark/80 px-2 py-1 font-mono text-[11px] text-slate-300"
            title="Sensibilité du trackpad"
            @click="cycleSensitivity"
          >
            ×{{ sensitivity }}
          </button>
        </template>

        <button
          type="button"
          class="min-h-0 rounded-full border border-slate-600/80 bg-dark/80 px-2 py-1 text-[11px] text-slate-200"
          @pointerdown="pressKey(ESC_KEY, $event)"
          @pointerup="releaseKey(ESC_KEY, $event)"
          @pointercancel="releaseKey(ESC_KEY, $event)"
          @lostpointercapture="releaseKey(ESC_KEY)"
        >
          Échap
        </button>

        <button
          type="button"
          class="min-h-0 rounded-full border border-neon-cyan/45 bg-dark/80 px-2 py-1 text-[11px] text-cyan-100"
          @pointerdown="pressKey(ENTER_KEY, $event)"
          @pointerup="releaseKey(ENTER_KEY, $event)"
          @pointercancel="releaseKey(ENTER_KEY, $event)"
          @lostpointercapture="releaseKey(ENTER_KEY)"
        >
          Entrée
        </button>

        <button
          type="button"
          class="min-h-0 rounded-full border border-slate-600/80 bg-dark/80 px-2 py-1 text-[11px] text-slate-200"
          aria-label="Ouvrir le clavier virtuel MS-DOS"
          @click="openMobileKeyboard"
        >
          ⌨
        </button>

        <button
          type="button"
          class="min-h-0 rounded-full border border-slate-700 bg-dark/80 px-2 py-1 text-[11px] text-slate-400"
          aria-label="Masquer la barre DOS"
          @click="landscapeBarCollapsed = true"
        >
          ▾
        </button>
      </div>
    </div>
  </div>

  <!-- PORTRAIT DOCK: below the 4:3 screen (zero overlap) -->
  <div
    v-else
    class="dos-controls select-none border-t border-neon-cyan/25 bg-dark-surface/95 px-3 py-2.5"
    style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));"
    aria-label="Contrôles tactiles MS-DOS"
  >
    <input
      ref="hiddenKeyboardInput"
      type="text"
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      class="sr-only"
      aria-label="Saisie clavier virtuel MS-DOS"
      @input="handleVirtualInput"
    />

    <!-- Top utility bar: mode tabs + keyboard + optional executable selector -->
    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-1 rounded-lg border border-slate-700 bg-dark p-0.5 text-xs">
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium"
          :class="activeTab === 'direct' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="selectMouseTab('direct')"
        >
          Direct
        </button>
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium"
          :class="activeTab === 'trackpad' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="selectMouseTab('trackpad')"
        >
          Trackpad
        </button>
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium"
          :class="activeTab === 'pad' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="activeTab = 'pad'"
        >
          Pad
        </button>
        <button
          type="button"
          class="rounded-md px-2.5 py-1 font-medium"
          :class="activeTab === 'custom' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="activeTab = 'custom'"
        >
          Perso ({{ props.customShortcuts.length }})
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <select
          v-if="props.executables.length > 0"
          :value="props.activeExecutable || DOS_PROMPT_SENTINEL"
          aria-label="Exécutable MS-DOS"
          class="max-w-[9.5rem] truncate rounded-lg border border-slate-600/80 bg-dark px-2 py-1 font-mono text-[11px] text-neon-cyan"
          @change="handleExecutableSelect"
        >
          <option :value="DOS_PROMPT_SENTINEL">Invite C:\&gt;</option>
          <option v-for="exe in props.executables" :key="exe" :value="exe">
            {{ exe }}
          </option>
        </select>

        <button
          type="button"
          class="rounded-lg border px-2.5 py-1 text-xs font-medium"
          :class="
            rightClickArmed
              ? 'border-amber-400 bg-amber-500/25 text-amber-200'
              : 'border-slate-600/80 bg-dark text-slate-300'
          "
          @click="rightClickArmed = !rightClickArmed"
        >
          {{ rightClickArmed ? 'Clic D armé' : 'Clic D' }}
        </button>

        <button
          type="button"
          class="rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1 text-xs font-medium text-slate-200"
          @click="openMobileKeyboard"
        >
          ⌨ Clavier
        </button>
      </div>
    </div>

    <!-- Mode 1: Relative Touch Trackpad -->
    <div v-if="activeTab === 'trackpad'" class="space-y-2">
      <div
        role="application"
        aria-label="Trackpad tactile relatif MS-DOS"
        class="trackpad-surface flex h-32 w-full flex-col items-center justify-center rounded-xl border border-neon-cyan/35 bg-dark/90 text-center shadow-inner shadow-black/70 sm:h-36"
        @pointerdown="handleTrackpadDown"
        @pointermove="handleTrackpadMove"
        @pointerup="handleTrackpadUp"
        @pointercancel="handleTrackpadUp"
      >
        <span class="font-pixel text-[10px] text-neon-cyan/80">TRACKPAD SOURIS</span>
        <span class="mt-1 text-[11px] text-slate-400">
          Glisser = déplacer · Tap = clic G · 2 doigts = clic D
        </span>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="dos-action-key border-neon-cyan/50 text-cyan-100"
            @click="emit('mouseClick', 0)"
          >
            Clic G
          </button>
          <button
            type="button"
            class="dos-action-key"
            :class="
              dragHeld
                ? 'border-neon-magenta bg-neon-magenta/30 text-white'
                : 'border-slate-600/80 text-slate-200'
            "
            :aria-pressed="dragHeld"
            @click="toggleDragHold"
          >
            {{ dragHeld ? 'Drag actif' : 'Drag' }}
          </button>
          <button
            type="button"
            class="dos-action-key border-amber-400/50 text-amber-100"
            @click="emit('mouseClick', 1)"
          >
            Clic D
          </button>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1.5 font-mono text-xs text-slate-300"
            title="Sensibilité du trackpad"
            @click="cycleSensitivity"
          >
            ×{{ sensitivity }}
          </button>
          <button
            type="button"
            class="dos-action-key min-w-0 border-slate-600/80 px-2.5 text-slate-200"
            @pointerdown="pressKey(ESC_KEY, $event)"
            @pointerup="releaseKey(ESC_KEY, $event)"
            @pointercancel="releaseKey(ESC_KEY, $event)"
            @lostpointercapture="releaseKey(ESC_KEY)"
          >
            Échap
          </button>
          <button
            type="button"
            class="dos-action-key min-w-0 border-neon-cyan/50 px-2.5 text-cyan-100"
            @pointerdown="pressKey(ENTER_KEY, $event)"
            @pointerup="releaseKey(ENTER_KEY, $event)"
            @pointercancel="releaseKey(ENTER_KEY, $event)"
            @lostpointercapture="releaseKey(ENTER_KEY)"
          >
            Entrée
          </button>
        </div>
      </div>
    </div>

    <!-- Mode 1b: Direct Touch on DOS screen -->
    <div v-else-if="activeTab === 'direct'" class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-slate-300">
        Tape directement sur l'écran du jeu pour cliquer · <strong>2 doigts</strong> ou <strong>Clic D</strong> = clic droit.
      </p>
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="dos-action-key min-w-0 px-2.5"
          :class="
            dragHeld
              ? 'border-neon-magenta bg-neon-magenta/30 text-white'
              : 'border-slate-600/80 text-slate-200'
          "
          :aria-pressed="dragHeld"
          @click="toggleDragHold"
        >
          {{ dragHeld ? 'Drag actif' : 'Drag' }}
        </button>
        <button
          type="button"
          class="dos-action-key min-w-0 border-slate-600/80 px-2.5 text-slate-200"
          @pointerdown="pressKey(ESC_KEY, $event)"
          @pointerup="releaseKey(ESC_KEY, $event)"
          @pointercancel="releaseKey(ESC_KEY, $event)"
          @lostpointercapture="releaseKey(ESC_KEY)"
        >
          Échap
        </button>
        <button
          type="button"
          class="dos-action-key min-w-0 border-neon-cyan/50 px-2.5 text-cyan-100"
          @pointerdown="pressKey(ENTER_KEY, $event)"
          @pointerup="releaseKey(ENTER_KEY, $event)"
          @pointercancel="releaseKey(ENTER_KEY, $event)"
          @lostpointercapture="releaseKey(ENTER_KEY)"
        >
          Entrée
        </button>
      </div>
    </div>

    <!-- Mode 2: Directional Pad + Presets -->
    <div v-else-if="activeTab === 'pad'" class="space-y-2">
      <div class="flex justify-end">
        <div class="flex items-center gap-1 rounded-lg border border-slate-700 bg-dark p-0.5 text-xs">
          <button
            type="button"
            class="rounded-md px-2 py-0.5"
            :class="padPreset === 'rpg' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
            @click="padPreset = 'rpg'"
          >
            RPG / Menu
          </button>
          <button
            type="button"
            class="rounded-md px-2 py-0.5"
            :class="padPreset === 'action' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
            @click="padPreset = 'action'"
          >
            Action
          </button>
        </div>
      </div>

      <div class="flex items-center justify-between gap-3">
        <div class="grid grid-cols-3 gap-1.5">
          <span aria-hidden="true" />
          <button
            type="button"
            class="dos-key"
            :class="{ 'is-active': activeKeys.up }"
            aria-label="Flèche Haut"
            @pointerdown="pressKey(UP_KEY, $event)"
            @pointerup="releaseKey(UP_KEY, $event)"
            @pointercancel="releaseKey(UP_KEY, $event)"
            @lostpointercapture="releaseKey(UP_KEY)"
          >
            ▲
          </button>
          <span aria-hidden="true" />
          <button
            type="button"
            class="dos-key"
            :class="{ 'is-active': activeKeys.left }"
            aria-label="Flèche Gauche"
            @pointerdown="pressKey(LEFT_KEY, $event)"
            @pointerup="releaseKey(LEFT_KEY, $event)"
            @pointercancel="releaseKey(LEFT_KEY, $event)"
            @lostpointercapture="releaseKey(LEFT_KEY)"
          >
            ◀
          </button>
          <button
            type="button"
            class="dos-key"
            :class="{ 'is-active': activeKeys.down }"
            aria-label="Flèche Bas"
            @pointerdown="pressKey(DOWN_KEY, $event)"
            @pointerup="releaseKey(DOWN_KEY, $event)"
            @pointercancel="releaseKey(DOWN_KEY, $event)"
            @lostpointercapture="releaseKey(DOWN_KEY)"
          >
            ▼
          </button>
          <button
            type="button"
            class="dos-key"
            :class="{ 'is-active': activeKeys.right }"
            aria-label="Flèche Droite"
            @pointerdown="pressKey(RIGHT_KEY, $event)"
            @pointerup="releaseKey(RIGHT_KEY, $event)"
            @pointercancel="releaseKey(RIGHT_KEY, $event)"
            @lostpointercapture="releaseKey(RIGHT_KEY)"
          >
            ▶
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <button
            v-for="spec in profiles[padPreset]"
            :key="spec.id"
            type="button"
            class="dos-action-key"
            :class="[
              activeKeys[spec.id] ? 'is-active' : '',
              spec.accent === 'magenta'
                ? 'border-neon-magenta/60 text-pink-100'
                : spec.accent === 'amber'
                  ? 'border-amber-400/60 text-amber-100'
                  : 'border-neon-cyan/50 text-cyan-100',
            ]"
            @pointerdown="pressKey(spec, $event)"
            @pointerup="releaseKey(spec, $event)"
            @pointercancel="releaseKey(spec, $event)"
            @lostpointercapture="releaseKey(spec)"
          >
            {{ spec.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Mode 3: Per-game Custom Shortcuts -->
    <div v-else class="space-y-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <div
          v-for="shortcut in props.customShortcuts"
          :key="shortcut.id"
          class="inline-flex items-center overflow-hidden rounded-lg border border-neon-cyan/50 bg-dark"
        >
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-semibold text-cyan-100"
            :class="{ 'bg-neon-cyan/35 text-white': activeKeys[shortcut.id] }"
            @pointerdown="pressKey(shortcut, $event)"
            @pointerup="releaseKey(shortcut, $event)"
            @pointercancel="releaseKey(shortcut, $event)"
            @lostpointercapture="releaseKey(shortcut)"
          >
            {{ shortcut.label }}
          </button>
          <button
            v-if="isEditingCustom"
            type="button"
            class="border-l border-slate-700 px-2 py-1.5 text-xs text-rose-300"
            :aria-label="`Supprimer le raccourci ${shortcut.label}`"
            @click="removeCustomShortcut(shortcut.id)"
          >
            ✕
          </button>
        </div>

        <p v-if="props.customShortcuts.length === 0" class="text-xs text-slate-400">
          Aucun raccourci enregistré pour ce jeu. Ajoute tes touches favorites (F5, I, M, 1…).
        </p>

        <button
          type="button"
          class="ml-auto rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1 text-xs text-slate-200"
          @click="isEditingCustom = !isEditingCustom"
        >
          {{ isEditingCustom ? 'Terminer' : '✎ Éditer' }}
        </button>
      </div>

      <form
        v-if="isEditingCustom || props.customShortcuts.length === 0"
        class="flex flex-wrap items-center gap-1.5"
        @submit.prevent="addCustomShortcut"
      >
        <select
          v-model="newShortcutKey"
          aria-label="Touche DOS à ajouter"
          class="rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1.5 text-xs text-white"
        >
          <option v-for="opt in SHORTCUT_KEY_OPTIONS" :key="opt.code" :value="opt.label">
            {{ opt.label }}
          </option>
        </select>

        <input
          v-model="newShortcutLabel"
          type="text"
          maxlength="14"
          placeholder="Libellé (ex. Sauver)"
          aria-label="Libellé du raccourci"
          class="min-w-[8rem] flex-1 rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
        />

        <button type="submit" class="retro-btn-primary px-3 py-1.5 text-xs">+ Ajouter</button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.dos-controls,
.direct-surface,
.trackpad-surface,
.dos-key,
.dos-action-key {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.direct-tap-ripple {
  width: 2rem;
  height: 2rem;
  animation: dos-tap-ripple 260ms ease-out forwards;
}

@keyframes dos-tap-ripple {
  from {
    opacity: 0.95;
    transform: translate(-50%, -50%) scale(0.45);
  }
  to {
    opacity: 0;
    transform: translate(-50%, -50%) scale(1.25);
  }
}

@media (prefers-reduced-motion: reduce) {
  .direct-tap-ripple {
    animation: none;
    opacity: 0.8;
  }
}

.dos-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.85rem;
  height: 2.65rem;
  border-radius: 0.6rem;
  border: 1px solid rgba(0, 255, 245, 0.4);
  background: rgba(17, 24, 49, 0.92);
  color: #67e8f9;
  font-size: 0.85rem;
}

.dos-action-key {
  min-width: 4.5rem;
  padding: 0.5rem 0.7rem;
  border-radius: 0.6rem;
  border-width: 1px;
  background: rgba(17, 24, 49, 0.92);
  font-size: 0.78rem;
  font-weight: 600;
}

.dos-key.is-active,
.dos-action-key.is-active {
  background: rgba(0, 255, 245, 0.35);
  border-color: #00fff5;
  color: #ffffff;
  transform: scale(0.95);
}
</style>
