<script setup lang="ts">
import { computed } from 'vue'

const route = useRoute()
const isPlayerRoute = computed(() => route.path.startsWith('/play/'))
</script>

<template>
  <div class="relative min-h-dvh bg-dark font-sans text-slate-100">
    <Starfield v-if="!isPlayerRoute" class="pointer-events-none fixed inset-0 z-0 opacity-65" />
    <div v-if="!isPlayerRoute" class="crt-overlay pointer-events-none fixed inset-0 z-10" />
    <div class="relative z-20">
      <NuxtPage />
    </div>
  </div>
</template>
