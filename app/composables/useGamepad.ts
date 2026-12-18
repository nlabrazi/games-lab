import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

export const useGamepad = () => {
  const connectedNames = ref<string[]>([])
  const isTouchDevice = ref(false)
  const touchOverlayPreference = ref<boolean | null>(null)

  const hasPhysicalGamepad = computed(() => connectedNames.value.length > 0)

  const showTouchOverlay = computed({
    get: () => {
      if (touchOverlayPreference.value !== null) {
        return touchOverlayPreference.value
      }
      return isTouchDevice.value && !hasPhysicalGamepad.value
    },
    set: (value: boolean) => {
      touchOverlayPreference.value = value
    },
  })

  const refreshConnectedGamepads = () => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      connectedNames.value = []
      return
    }
    const pads = Array.from(navigator.getGamepads() ?? []).filter((pad): pad is Gamepad =>
      Boolean(pad?.connected),
    )
    connectedNames.value = pads.map((pad) => pad.id)
  }

  const handleConnected = () => {
    refreshConnectedGamepads()
    if (touchOverlayPreference.value === null) {
      // Automatically stays hidden while a physical controller is active
    }
  }

  const handleDisconnected = () => {
    refreshConnectedGamepads()
  }

  onMounted(() => {
    if (typeof window === 'undefined') return
    isTouchDevice.value =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia?.('(pointer: coarse)').matches ||
      false

    refreshConnectedGamepads()
    window.addEventListener('gamepadconnected', handleConnected)
    window.addEventListener('gamepaddisconnected', handleDisconnected)
  })

  onBeforeUnmount(() => {
    if (typeof window === 'undefined') return
    window.removeEventListener('gamepadconnected', handleConnected)
    window.removeEventListener('gamepaddisconnected', handleDisconnected)
  })

  return {
    connectedNames,
    hasPhysicalGamepad,
    isTouchDevice,
    showTouchOverlay,
    refreshConnectedGamepads,
  }
}
