import type { ChannelId, ChannelTheme, SystemDefinition, SystemId } from '~/types/emulator'

export const ALL_CHANNEL_THEME: ChannelTheme = {
  id: 'all',
  channelCode: 'AV-0',
  name: 'Salon Multi-Consoles',
  shortName: 'Tous',
  manufacturer: 'Péritel',
  releaseYear: '1985–2001',
  accentColor: '#00fff5',
  ambientHex: '#0b1429',
  glowHex: '#ff2a9d',
  tagline: 'Toutes tes consoles branchées sur le téléviseur, prêtes à zapper.',
}

export const SYSTEMS: readonly SystemDefinition[] = [
  {
    id: 'gb',
    channelCode: 'CH-01',
    name: 'Game Boy',
    shortName: 'GB',
    manufacturer: 'Nintendo',
    releaseYear: '1989',
    engine: 'libretro',
    coreName: 'gambatte',
    extensions: ['.gb'],
    accentColor: '#84cc16',
    ambientHex: '#121d0c',
    glowHex: '#9bbc0f',
    tagline: 'Écran matrice verte 4 nuances et cartouches grises indestructibles.',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy',
  },
  {
    id: 'gbc',
    channelCode: 'CH-02',
    name: 'Game Boy Color',
    shortName: 'GBC',
    manufacturer: 'Nintendo',
    releaseYear: '1998',
    engine: 'libretro',
    coreName: 'gambatte',
    extensions: ['.gbc'],
    accentColor: '#a855f7',
    ambientHex: '#1b0f2c',
    glowHex: '#38bdf8',
    tagline: 'Coque Atomic Purple translucide et palettes 56 couleurs en poche.',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy Color',
  },
  {
    id: 'gba',
    channelCode: 'CH-03',
    name: 'Game Boy Advance',
    shortName: 'GBA',
    manufacturer: 'Nintendo',
    releaseYear: '2001',
    engine: 'libretro',
    coreName: 'mgba',
    extensions: ['.gba'],
    accentColor: '#6366f1',
    ambientHex: '#101433',
    glowHex: '#818cf8',
    tagline: '32-bit portable, gâchettes L/R et pixel art ultra-fin.',
    aspectRatio: '3 / 2',
    gamepadLayout: 'handheld-4',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy Advance',
  },
  {
    id: 'snes',
    channelCode: 'CH-04',
    name: 'Super Nintendo',
    shortName: 'SNES',
    manufacturer: 'Nintendo',
    releaseYear: '1990',
    engine: 'libretro',
    coreName: 'snes9x',
    extensions: ['.sfc', '.smc'],
    accentColor: '#ec4899',
    ambientHex: '#210e26',
    glowHex: '#8b5cf6',
    tagline: 'Mode 7, synthé 16-bit et manette aux 4 boutons couleur cultes.',
    aspectRatio: '4 / 3',
    gamepadLayout: 'snes-6',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Super Nintendo Entertainment System',
  },
  {
    id: 'nes',
    channelCode: 'CH-05',
    name: 'NES',
    shortName: 'NES',
    manufacturer: 'Nintendo',
    releaseYear: '1985',
    engine: 'libretro',
    coreName: 'fceumm',
    extensions: ['.nes'],
    accentColor: '#ef4444',
    ambientHex: '#250e12',
    glowHex: '#f97316',
    tagline: '8-bit pur jus — insère la cartouche et appuie sur Power.',
    aspectRatio: '4 / 3',
    gamepadLayout: 'nes-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Nintendo Entertainment System',
  },
  {
    id: 'megadrive',
    channelCode: 'CH-06',
    name: 'Mega Drive',
    shortName: 'MD',
    manufacturer: 'Sega',
    releaseYear: '1988',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.md', '.gen', '.smd'],
    accentColor: '#3b82f6',
    ambientHex: '#0b1630',
    glowHex: '#e11d48',
    tagline: 'Blast Processing 16-bit, basses FM et ambiance arcade à la maison.',
    aspectRatio: '4 / 3',
    gamepadLayout: 'sega-6',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Mega Drive - Genesis',
  },
  {
    id: 'mastersystem',
    channelCode: 'CH-07',
    name: 'Master System',
    shortName: 'SMS',
    manufacturer: 'Sega',
    releaseYear: '1986',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.sms'],
    accentColor: '#06b6d4',
    ambientHex: '#081d26',
    glowHex: '#ef4444',
    tagline: 'Grille cyber 8-bit et classiques Sega Card sur tube cathodique.',
    aspectRatio: '4 / 3',
    gamepadLayout: 'nes-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Master System - Mark III',
  },
  {
    id: 'gamegear',
    channelCode: 'CH-08',
    name: 'Game Gear',
    shortName: 'GG',
    manufacturer: 'Sega',
    releaseYear: '1990',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.gg'],
    accentColor: '#f59e0b',
    ambientHex: '#241708',
    glowHex: '#38bdf8',
    tagline: 'Portable couleur rétro-éclairée, sans les 6 piles à changer.',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Game Gear',
  },
  {
    id: 'dos',
    channelCode: 'VGA',
    name: 'MS-DOS',
    shortName: 'DOS',
    manufacturer: 'PC',
    releaseYear: '1981–1999',
    engine: 'jsdos',
    extensions: ['.jsdos', '.zip'],
    accentColor: '#22d3ee',
    ambientHex: '#071d22',
    glowHex: '#facc15',
    tagline: 'Invite C:\\>, Sound Blaster 16 et archives .zip / .jsdos prêtes à lancer.',
    aspectRatio: '4 / 3',
    gamepadLayout: 'dos',
    supportsSaveStates: false,
    libretroThumbnailDir: 'DOS',
  },
] as const

export const SYSTEM_MAP: Record<SystemId, SystemDefinition> = SYSTEMS.reduce(
  (acc, system) => {
    acc[system.id] = system
    return acc
  },
  {} as Record<SystemId, SystemDefinition>,
)

export const CHANNEL_IDS: readonly ChannelId[] = ['all', ...SYSTEMS.map((s) => s.id)]

export const SUPPORTED_EXTENSIONS = SYSTEMS.flatMap((system) => system.extensions)

export const ACCEPT_ROM_FILES = SUPPORTED_EXTENSIONS.join(',')

export const getSystemDefinition = (id: SystemId): SystemDefinition => SYSTEM_MAP[id]

export const getChannelTheme = (id: ChannelId): ChannelTheme =>
  id === 'all' ? ALL_CHANNEL_THEME : SYSTEM_MAP[id]

export const getSystemAcceptFilter = (id: ChannelId): string => {
  if (id === 'all') return ACCEPT_ROM_FILES
  const exts = SYSTEM_MAP[id].extensions
  return exts.includes('.zip') ? exts.join(',') : [...exts, '.zip'].join(',')
}

export const detectSystemFromFileName = (fileName: string): SystemId | null => {
  const lower = fileName.trim().toLowerCase()
  if (lower.endsWith('.zip')) return null
  for (const system of SYSTEMS) {
    if (system.extensions.some((ext) => ext !== '.zip' && lower.endsWith(ext))) {
      return system.id
    }
  }
  return null
}

export const formatGameTitle = (fileName: string): string => {
  const withoutExtension = fileName.replace(/\.[^.]+$/, '')
  const cleaned = withoutExtension
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return cleaned || withoutExtension || 'Jeu sans titre'
}
