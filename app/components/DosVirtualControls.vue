<script setup lang="ts">
import { onBeforeUnmount, reactive, ref } from 'vue'

interface DosKeySpec {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
  accent?: 'cyan' | 'magenta' | 'amber'
}

const rightClickArmed = defineModel<boolean>('rightClickArmed', { default: false })

const emit = defineEmits<{
  sendKey: [keyCode: number, pressed: boolean]
}>()

const activeKeys = reactive<Record<string, boolean>>({})
const profile = ref<'rpg' | 'action'>('rpg')
const hiddenKeyboardInput = ref<HTMLInputElement | null>(null)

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

const profiles: Record<'rpg' | 'action', DosKeySpec[]> = {
  rpg: [
    { id: 'space', label: 'Espace', keyCode: 32, key: ' ', code: 'Space', accent: 'magenta' },
    { id: 'enter', label: 'Entrée', keyCode: 13, key: 'Enter', code: 'Enter', accent: 'cyan' },
    { id: 'esc', label: 'Échap', keyCode: 27, key: 'Escape', code: 'Escape' },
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

const dispatchKey = (spec: DosKeySpec, pressed: boolean) => {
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

const pressKey = (spec: DosKeySpec, event: PointerEvent) => {
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  dispatchKey(spec, true)
}

const releaseKey = (spec: DosKeySpec, event?: PointerEvent) => {
  event?.preventDefault()
  if (activeKeys[spec.id]) {
    dispatchKey(spec, false)
  }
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
  setTimeout(() => dispatchKey(spec, false), 60)
}

onBeforeUnmount(() => {
  for (const spec of [...dpadKeys, ...profiles.rpg, ...profiles.action]) {
    if (activeKeys[spec.id]) {
      dispatchKey(spec, false)
    }
  }
})
</script>

<template>
  <div
    class="dos-controls select-none border-t border-neon-cyan/25 bg-dark-surface/95 px-3 py-3"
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

    <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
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
          {{ rightClickArmed ? 'Clic droit armé' : 'Clic droit' }}
        </button>

        <button
          type="button"
          class="rounded-lg border border-slate-600/80 bg-dark px-2.5 py-1 text-xs font-medium text-slate-200"
          @click="openMobileKeyboard"
        >
          ⌨ Clavier
        </button>
      </div>

      <div class="flex items-center gap-1 rounded-lg border border-slate-700 bg-dark p-0.5 text-xs">
        <button
          type="button"
          class="rounded-md px-2 py-1"
          :class="profile === 'rpg' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="profile = 'rpg'"
        >
          RPG / Menu
        </button>
        <button
          type="button"
          class="rounded-md px-2 py-1"
          :class="profile === 'action' ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-slate-400'"
          @click="profile = 'action'"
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
          v-for="spec in profiles[profile]"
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
</template>

<style scoped>
.dos-controls,
.dos-key,
.dos-action-key {
  touch-action: none;
  user-select: none;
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
  min-width: 5.2rem;
  padding: 0.65rem 0.75rem;
  border-radius: 0.65rem;
  border-width: 1px;
  background: rgba(17, 24, 49, 0.92);
  font-size: 0.8rem;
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
