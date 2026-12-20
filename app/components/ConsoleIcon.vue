<script setup lang="ts">
import type { ChannelId } from '~/types/emulator'

withDefaults(
  defineProps<{
    systemId: ChannelId
    accentColor?: string
  }>(),
  {
    accentColor: '#00fff5',
  },
)
</script>

<template>
  <svg
    viewBox="0 0 64 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    class="console-icon shrink-0"
  >
    <!-- ALL / Retro CRT TV -->
    <template v-if="systemId === 'all'">
      <path d="M25 9 19 3M39 9l6-6" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" />
      <rect x="6" y="9" width="52" height="34" rx="6" fill="#232a3b" stroke="#64748b" stroke-width="2" />
      <rect x="10.5" y="13.5" width="33" height="25" rx="3.5" fill="#071120" stroke="#334155" stroke-width="1.5" />
      <path d="M14 26h5l3-6 4 12 3-6h11" stroke="#00fff5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="50.5" cy="18.5" r="2.2" fill="#ff2a9d" />
      <path d="M47.5 25h6M47.5 28.5h6M47.5 32h6M47.5 35.5h6" stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" />
    </template>

    <!-- Game Boy DMG (Classic grey shell + olive LCD + burgundy A/B) -->
    <template v-else-if="systemId === 'gb'">
      <path
        d="M19 4h26a2.5 2.5 0 0 1 2.5 2.5v31a6.5 6.5 0 0 1-6.5 6.5H19a2.5 2.5 0 0 1-2.5-2.5v-35A2.5 2.5 0 0 1 19 4Z"
        fill="#d6d3cb"
        stroke="#94a3b8"
        stroke-width="1.4"
      />
      <rect x="20" y="7.5" width="24" height="17" rx="2" fill="#475569" />
      <circle cx="22.2" cy="12.5" r="1.1" fill="#ef4444" />
      <rect x="24.5" y="9.5" width="17" height="13" rx="1" fill="#8bac0f" stroke="#306230" stroke-width="1.2" />
      <path d="M27.5 14h6M27.5 17.5h10" stroke="#306230" stroke-width="1.5" stroke-linecap="round" />
      <path d="M21 31.5h6.5M24.25 28.25v6.5" stroke="#1e293b" stroke-width="2.4" stroke-linecap="round" />
      <circle cx="41.5" cy="30.5" r="2.2" fill="#9d174d" />
      <circle cx="36.2" cy="33.5" r="2.2" fill="#9d174d" />
      <path d="M27.5 39l3-1.2M32.5 39l3-1.2" stroke="#64748b" stroke-width="1.5" stroke-linecap="round" />
      <path d="M40.5 38.5l2.5 2.5M43 37l2 2" stroke="#94a3b8" stroke-width="1.2" stroke-linecap="round" />
    </template>

    <!-- Game Boy Color (Atomic Purple translucent shell + vivid color screen) -->
    <template v-else-if="systemId === 'gbc'">
      <path
        d="M19 4h26a2.5 2.5 0 0 1 2.5 2.5v30.5c0 4-3.2 7-7.2 7H23.7c-4 0-7.2-3-7.2-7V6.5A2.5 2.5 0 0 1 19 4Z"
        fill="#7c3aed"
        stroke="#c4b5fd"
        stroke-width="1.4"
      />
      <rect x="20" y="7.5" width="24" height="17" rx="2.5" fill="#18181b" />
      <circle cx="22.2" cy="12.5" r="1.2" fill="#ef4444" />
      <rect x="24.5" y="9.5" width="17" height="13" rx="1" fill="#0f172a" />
      <rect x="26" y="11" width="5" height="4.5" rx="0.8" fill="#38bdf8" />
      <rect x="32" y="11" width="8" height="4.5" rx="0.8" fill="#facc15" />
      <rect x="26" y="16.5" width="8" height="4.5" rx="0.8" fill="#f43f5e" />
      <rect x="35" y="16.5" width="5" height="4.5" rx="0.8" fill="#4ade80" />
      <path d="M21 31.5h6.5M24.25 28.25v6.5" stroke="#18181b" stroke-width="2.4" stroke-linecap="round" />
      <circle cx="41.5" cy="30.5" r="2.2" fill="#18181b" />
      <circle cx="36.2" cy="33.5" r="2.2" fill="#18181b" />
      <path d="M28.5 39h3M33 39h3" stroke="#ddd6fe" stroke-width="1.5" stroke-linecap="round" />
    </template>

    <!-- Game Boy Advance (Classic Indigo shell + grey bumpers + wide screen) -->
    <template v-else-if="systemId === 'gba'">
      <path d="M11 11.5c4-2 9-2.5 13-2.5h16c4 0 9 .5 13 2.5" stroke="#cbd5e1" stroke-width="3" stroke-linecap="round" />
      <path
        d="M11 12.5c5.5-2.2 36.5-2.2 42 0 4.5 2 6.5 6.5 6.5 12s-2 10-6.5 12c-5.5 2.2-36.5 2.2-42 0-4.5-2-6.5-6.5-6.5-12s2-10 6.5-12Z"
        fill="#4f46e5"
        stroke="#a5b4fc"
        stroke-width="1.4"
      />
      <rect x="19" y="13.5" width="26" height="19.5" rx="2.5" fill="#1e293b" />
      <rect x="21.5" y="15.5" width="21" height="15" rx="1.2" fill="#0ea5e9" fill-opacity="0.35" stroke="#38bdf8" stroke-width="1.2" />
      <path d="M10 23.5h6.5M13.25 20.25v6.5" stroke="#e2e8f0" stroke-width="2.3" stroke-linecap="round" />
      <circle cx="53.5" cy="21.5" r="2.2" fill="#e2e8f0" />
      <circle cx="48.5" cy="25" r="2.2" fill="#e2e8f0" />
      <circle cx="14.5" cy="31.5" r="1.2" fill="#cbd5e1" />
      <circle cx="14.5" cy="34.5" r="1.2" fill="#cbd5e1" />
    </template>

    <!-- Super Nintendo (Classic grey EU/JP controller + 4 iconic colored buttons) -->
    <template v-else-if="systemId === 'snes'">
      <path d="M12 14.5h11M41 14.5h11" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" />
      <path
        d="M16.5 14.5h31a11.5 11.5 0 0 1 0 23h-7.5l-2.5-3h-11l-2.5 3h-7.5a11.5 11.5 0 0 1 0-23Z"
        fill="#cbd5e1"
        stroke="#64748b"
        stroke-width="1.4"
        stroke-linejoin="round"
      />
      <circle cx="16.5" cy="26" r="7.5" fill="#94a3b8" fill-opacity="0.45" />
      <circle cx="47.5" cy="26" r="7.5" fill="#94a3b8" fill-opacity="0.45" />
      <path d="M12.5 26h8M16.5 22v8" stroke="#1e293b" stroke-width="2.6" stroke-linecap="round" />
      <path d="M27.5 29l3.2-3.2M33 29l3.2-3.2" stroke="#475569" stroke-width="2" stroke-linecap="round" />
      <circle cx="47.5" cy="21.5" r="2.2" fill="#2563eb" />
      <circle cx="52" cy="26" r="2.2" fill="#dc2626" />
      <circle cx="47.5" cy="30.5" r="2.2" fill="#eab308" />
      <circle cx="43" cy="26" r="2.2" fill="#16a34a" />
    </template>

    <!-- NES (Classic light-grey & charcoal rectangular pad + crimson A/B) -->
    <template v-else-if="systemId === 'nes'">
      <rect x="6" y="13" width="52" height="24" rx="2.5" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.4" />
      <rect x="9.5" y="16.5" width="45" height="17" rx="1.5" fill="#1e293b" />
      <rect x="26" y="16.5" width="12" height="6" fill="#64748b" />
      <rect x="26" y="29" width="12" height="4.5" fill="#64748b" />
      <path d="M13.5 25h7.5M17.25 21.25v7.5" stroke="#0f172a" stroke-width="3.6" stroke-linecap="square" />
      <path d="M13.5 25h7.5M17.25 21.25v7.5" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="square" />
      <rect x="27" y="25" width="4.2" height="2.2" rx="1" fill="#0f172a" />
      <rect x="32.8" y="25" width="4.2" height="2.2" rx="1" fill="#0f172a" />
      <rect x="40.5" y="23.5" width="5.5" height="5.5" rx="1" fill="#e2e8f0" />
      <rect x="47.5" y="23.5" width="5.5" height="5.5" rx="1" fill="#e2e8f0" />
      <circle cx="43.25" cy="26.25" r="2.1" fill="#dc2626" />
      <circle cx="50.25" cy="26.25" r="2.1" fill="#dc2626" />
    </template>

    <!-- Mega Drive (Matte black console + iconic blue/gold 16-BIT central ring) -->
    <template v-else-if="systemId === 'megadrive'">
      <rect x="7" y="11" width="50" height="28" rx="5.5" fill="#181c28" stroke="#475569" stroke-width="1.6" />
      <circle cx="32" cy="25" r="10.5" fill="#0f172a" stroke="#3b82f6" stroke-width="2" />
      <rect x="23.5" y="21.5" width="17" height="4.5" rx="1" fill="#334155" stroke="#94a3b8" stroke-width="1" />
      <path d="M27 29.5h10" stroke="#facc15" stroke-width="1.8" stroke-linecap="round" />
      <path d="M12 17h6M12 20.5h4" stroke="#64748b" stroke-width="1.6" stroke-linecap="round" />
      <rect x="12" y="30" width="5" height="3" rx="1" fill="#3b82f6" />
      <circle cx="50" cy="31" r="2" fill="#ef4444" />
    </template>

    <!-- Master System (Angular black 80s deck + crimson stripe & cyan Sega grid) -->
    <template v-else-if="systemId === 'mastersystem'">
      <path d="M7 14h50l-3.5 22H10.5L7 14Z" fill="#181c28" stroke="#475569" stroke-width="1.6" stroke-linejoin="round" />
      <path d="M9.5 19.5h45" stroke="#dc2626" stroke-width="2.4" />
      <rect x="35.5" y="23.5" width="13.5" height="8" rx="1.2" fill="#083344" stroke="#06b6d4" stroke-width="1.4" />
      <path d="M35.5 27.5h13.5M40 23.5v8M44.5 23.5v8" stroke="#06b6d4" stroke-width="0.9" opacity="0.7" />
      <path d="M14 25h15M14 29h11" stroke="#e2e8f0" stroke-width="1.8" stroke-linecap="round" />
    </template>

    <!-- Game Gear (Wide black handheld + glowing color screen + 3 RGB diagonal pills) -->
    <template v-else-if="systemId === 'gamegear'">
      <rect x="5" y="11" width="54" height="26" rx="11" fill="#1e2433" stroke="#64748b" stroke-width="1.6" />
      <rect x="19" y="14.5" width="26" height="19" rx="2.5" fill="#0f172a" stroke="#475569" stroke-width="1.2" />
      <rect x="21.5" y="16.8" width="21" height="14.4" rx="1.2" fill="#f59e0b" fill-opacity="0.28" stroke="#fbbf24" stroke-width="1.2" />
      <circle cx="12.5" cy="24" r="3.6" fill="#0f172a" stroke="#94a3b8" stroke-width="1.4" />
      <circle cx="52.5" cy="21.5" r="2.2" fill="#38bdf8" />
      <circle cx="48.2" cy="26" r="2.2" fill="#38bdf8" />
      <path d="M46.5 15.2l2.2-1.4" stroke="#ef4444" stroke-width="2" stroke-linecap="round" />
      <path d="M49.5 16.5l2.2-1.4" stroke="#22c55e" stroke-width="2" stroke-linecap="round" />
      <path d="M52.5 17.8l2.2-1.4" stroke="#3b82f6" stroke-width="2" stroke-linecap="round" />
    </template>

    <!-- Sega 32X (Black mushroom add-on + crimson/gold 32X badge) -->
    <template v-else-if="systemId === 'sega32x'">
      <path d="M12 19c4-6 36-6 40 0l5 12c1 3-1 6-5 6H12c-4 0-6-3-5-6l5-12Z" fill="#181c28" stroke="#64748b" stroke-width="1.6" />
      <rect x="21" y="18.5" width="22" height="5" rx="1.5" fill="#0f172a" stroke="#f43f5e" stroke-width="1.3" />
      <path d="M18 30.5h28" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" />
      <circle cx="14" cy="30.5" r="2" fill="#f43f5e" />
      <circle cx="50" cy="30.5" r="2" fill="#f43f5e" />
    </template>

    <!-- PlayStation 1 (Iconic light-grey square console + round disc lid + 4-color accents) -->
    <template v-else-if="systemId === 'ps1'">
      <rect x="7" y="10" width="50" height="30" rx="3.5" fill="#cbd5e1" stroke="#64748b" stroke-width="1.5" />
      <circle cx="32" cy="24" r="11" fill="#94a3b8" stroke="#475569" stroke-width="1.6" />
      <circle cx="32" cy="24" r="4" fill="#cbd5e1" stroke="#475569" stroke-width="1.2" />
      <circle cx="13.5" cy="18" r="2.6" fill="#e2e8f0" stroke="#475569" stroke-width="1.2" />
      <circle cx="13.5" cy="27" r="2.1" fill="#e2e8f0" stroke="#475569" stroke-width="1.2" />
      <circle cx="50.5" cy="18" r="2.6" fill="#e2e8f0" stroke="#475569" stroke-width="1.2" />
      <circle cx="13.5" cy="13.5" r="1.2" fill="#22c55e" />
      <rect x="13" y="34.5" width="12" height="3" rx="0.8" fill="#475569" />
      <rect x="39" y="34.5" width="12" height="3" rx="0.8" fill="#475569" />
      <circle cx="48.5" cy="27.5" r="1.3" fill="#38bdf8" />
      <circle cx="52" cy="27.5" r="1.3" fill="#ec4899" />
    </template>

    <!-- PC Engine (Compact white/cream square console + HuCard orange slot) -->
    <template v-else-if="systemId === 'pce'">
      <rect x="11" y="8" width="42" height="32" rx="3.5" fill="#f1efe9" stroke="#94a3b8" stroke-width="1.5" />
      <rect x="15" y="12" width="34" height="16" rx="2" fill="#e2dfd6" stroke="#cbd5e1" stroke-width="1" />
      <rect x="20" y="17.5" width="24" height="4.5" rx="1" fill="#1e293b" />
      <rect x="22" y="18.7" width="20" height="2" rx="0.5" fill="#f97316" />
      <rect x="15" y="32" width="11" height="4" rx="1" fill="#dc2626" />
      <circle cx="44" cy="34" r="2.2" fill="#334155" />
    </template>

    <!-- Neo Geo Pocket Color (Metallic blue/silver handheld + clicky thumbstick) -->
    <template v-else-if="systemId === 'ngp'">
      <rect x="6" y="11" width="52" height="26" rx="9" fill="#0284c7" stroke="#7dd3fc" stroke-width="1.5" />
      <rect x="19.5" y="14.5" width="25" height="19" rx="2" fill="#0f172a" stroke="#334155" stroke-width="1.2" />
      <rect x="22" y="16.8" width="20" height="14.4" rx="1" fill="#38bdf8" fill-opacity="0.3" stroke="#bae6fd" stroke-width="1" />
      <circle cx="13" cy="24" r="4.2" fill="#1e293b" stroke="#e2e8f0" stroke-width="1.5" />
      <circle cx="13" cy="24" r="1.6" fill="#facc15" />
      <circle cx="52" cy="22" r="2.2" fill="#facc15" />
      <circle cx="48" cy="26.5" r="2.2" fill="#ef4444" />
    </template>

    <!-- WonderSwan (Sleek pearl-teal handheld + dual 4-way X/Y buttons) -->
    <template v-else-if="systemId === 'wswan'">
      <rect x="5" y="12" width="54" height="24" rx="7" fill="#0f766e" stroke="#5eead4" stroke-width="1.5" />
      <rect x="21" y="15" width="24" height="16" rx="2" fill="#0f172a" stroke="#334155" stroke-width="1.2" />
      <rect x="23" y="17" width="20" height="12" rx="1" fill="#2dd4bf" fill-opacity="0.28" stroke="#5eead4" stroke-width="1" />
      <path d="M10.5 21h5M13 18.5v5" stroke="#e2e8f0" stroke-width="2" stroke-linecap="round" />
      <path d="M10.5 29h5M13 26.5v5" stroke="#99f6e4" stroke-width="2" stroke-linecap="round" />
      <circle cx="52.5" cy="21.5" r="2.2" fill="#f1f5f9" />
      <circle cx="49" cy="26.5" r="2.2" fill="#f1f5f9" />
    </template>

    <!-- Atari Lynx (Chunky matte-black handheld + warm amber screen) -->
    <template v-else-if="systemId === 'lynx'">
      <rect x="5" y="11" width="54" height="26" rx="6" fill="#262936" stroke="#64748b" stroke-width="1.6" />
      <rect x="19" y="14.5" width="26" height="19" rx="2" fill="#111827" stroke="#eab308" stroke-width="1.3" />
      <rect x="21.5" y="17" width="21" height="14" rx="1" fill="#eab308" fill-opacity="0.26" />
      <path d="M9.5 24h6.5M12.75 20.75v6.5" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round" />
      <circle cx="52.5" cy="19.5" r="2" fill="#eab308" />
      <circle cx="49" cy="23.5" r="2" fill="#f97316" />
      <circle cx="52.5" cy="28.5" r="1.8" fill="#eab308" />
    </template>

    <!-- Arcade / Neo Geo (Classic upright marquee cabinet + red balltop stick + 6 buttons) -->
    <template v-else-if="systemId === 'arcade'">
      <path d="M15 6h34l3 7v29H12V13l3-7Z" fill="#1e1b2e" stroke="#a855f7" stroke-width="1.6" stroke-linejoin="round" />
      <rect x="16" y="7.5" width="32" height="5" rx="1" fill="#e879f9" />
      <rect x="17" y="15" width="30" height="15" rx="2" fill="#090d1a" stroke="#facc15" stroke-width="1.3" />
      <path d="M22 25l4-5 4 3 5-5 4 7" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M12 32h40v8H12v-8Z" fill="#2e1065" />
      <path d="M21 36v-3" stroke="#cbd5e1" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="21" cy="32.5" r="2.2" fill="#ef4444" />
      <circle cx="31" cy="34.5" r="1.5" fill="#facc15" />
      <circle cx="35.5" cy="34.5" r="1.5" fill="#22c55e" />
      <circle cx="40" cy="34.5" r="1.5" fill="#38bdf8" />
      <circle cx="31" cy="38" r="1.5" fill="#ef4444" />
      <circle cx="35.5" cy="38" r="1.5" fill="#e879f9" />
      <circle cx="40" cy="38" r="1.5" fill="#f97316" />
    </template>

    <!-- Commodore Amiga 500 (Classic cream wedge keyboard + side floppy slot + Boing Ball badge) -->
    <template v-else-if="systemId === 'amiga'">
      <path
        d="M6 12.5A2.5 2.5 0 0 1 8.5 10h47a2.5 2.5 0 0 1 2.5 2.5v23a2.5 2.5 0 0 1-2.5 2.5h-47A2.5 2.5 0 0 1 6 35.5v-23Z"
        fill="#e7e0cf"
        stroke="#94a3b8"
        stroke-width="1.5"
      />
      <!-- Top ventilation ridges -->
      <path d="M11 14h24M11 16.5h24" stroke="#b8af9a" stroke-width="1.2" stroke-linecap="round" />
      <!-- Iconic Power / Drive LEDs -->
      <rect x="44" y="13.2" width="4.5" height="2" rx="0.6" fill="#ef4444" />
      <rect x="50" y="13.2" width="4.5" height="2" rx="0.6" fill="#22c55e" />
      <!-- Sculpted Amiga keyboard well -->
      <rect x="9.5" y="20" width="35" height="14.5" rx="1.5" fill="#9e9583" />
      <path
        d="M11.5 22.8h31M11.5 26h31M11.5 29.2h27M15.5 32.2h16"
        stroke="#f8f5ee"
        stroke-width="2"
        stroke-linecap="round"
        stroke-dasharray="3.2 2.2"
      />
      <!-- Numpad / right cluster + floppy drive notch -->
      <rect x="46.5" y="20" width="8.5" height="14.5" rx="1.2" fill="#8b8270" />
      <path d="M48.5 23h4.5M48.5 26.5h4.5M48.5 30h4.5" stroke="#f1ede3" stroke-width="1.6" stroke-linecap="round" />
      <!-- Iconic checkered Amiga Boing Ball accent -->
      <circle cx="40.5" cy="14.5" r="3.4" fill="#ffffff" stroke="#dc2626" stroke-width="1.1" />
      <path d="M37.4 14.5h6.2M40.5 11.4v6.2" stroke="#dc2626" stroke-width="1.3" />
      <path d="M38.2 12.4h2.3v2.1h-2.3zM40.5 14.5h2.3v2.1h-2.3z" fill="#dc2626" />
    </template>

    <!-- MS-DOS PC (Classic 90s beige CRT monitor + desktop tower w/ 3.5" floppy & C:\>) -->
    <template v-else>
      <rect x="12" y="5" width="40" height="26" rx="3" fill="#ded7c3" stroke="#9c937c" stroke-width="1.4" />
      <rect x="15.5" y="8.5" width="33" height="19" rx="1.8" fill="#0b1220" stroke="#475569" stroke-width="1.2" />
      <path d="M19.5 15.5l3.5 2.5-3.5 2.5M25.5 20.5h6" stroke="#22d3ee" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <rect x="25" y="31" width="14" height="3" fill="#bfb7a1" />
      <rect x="8" y="34" width="48" height="10" rx="2" fill="#ded7c3" stroke="#9c937c" stroke-width="1.4" />
      <rect x="36" y="37.5" width="15" height="3" rx="0.8" fill="#334155" />
      <circle cx="14.5" cy="39" r="1.6" fill="#22c55e" />
      <circle cx="19.5" cy="39" r="1.4" fill="#f59e0b" />
    </template>
  </svg>
</template>
