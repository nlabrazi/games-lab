import type { SystemDefinition, SystemId } from '~/types/emulator'

export const SYSTEMS: readonly SystemDefinition[] = [
  {
    id: 'gb',
    name: 'Game Boy',
    shortName: 'GB',
    manufacturer: 'Nintendo',
    engine: 'libretro',
    coreName: 'gambatte',
    extensions: ['.gb'],
    accentColor: '#84cc16',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy',
    defaultDescription: 'Classique Game Boy 8-bit — idéal en mode portrait tactile sur smartphone.',
  },
  {
    id: 'gbc',
    name: 'Game Boy Color',
    shortName: 'GBC',
    manufacturer: 'Nintendo',
    engine: 'libretro',
    coreName: 'gambatte',
    extensions: ['.gbc'],
    accentColor: '#a855f7',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy Color',
    defaultDescription: 'Cartouche Game Boy Color — sauvegarde SRAM et Save States rapides inclus.',
  },
  {
    id: 'gba',
    name: 'Game Boy Advance',
    shortName: 'GBA',
    manufacturer: 'Nintendo',
    engine: 'libretro',
    coreName: 'mgba',
    extensions: ['.gba'],
    accentColor: '#6366f1',
    aspectRatio: '3 / 2',
    gamepadLayout: 'handheld-4',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Game Boy Advance',
    defaultDescription: 'Portable 32-bit mGBA avec gâchettes L/R, avance rapide ×2 et sauvegardes.',
  },
  {
    id: 'snes',
    name: 'Super Nintendo',
    shortName: 'SNES',
    manufacturer: 'Nintendo',
    engine: 'libretro',
    coreName: 'snes9x',
    extensions: ['.sfc', '.smc'],
    accentColor: '#ec4899',
    aspectRatio: '4 / 3',
    gamepadLayout: 'snes-6',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Super Nintendo Entertainment System',
    defaultDescription: 'Console 16-bit Snes9x — pad 4 boutons + L/R et sauvegarde instantanée.',
  },
  {
    id: 'nes',
    name: 'NES',
    shortName: 'NES',
    manufacturer: 'Nintendo',
    engine: 'libretro',
    coreName: 'fceumm',
    extensions: ['.nes'],
    accentColor: '#ef4444',
    aspectRatio: '4 / 3',
    gamepadLayout: 'nes-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Nintendo - Nintendo Entertainment System',
    defaultDescription:
      'Classique NES 8-bit FCEUmm — jouable au clavier, tactile ou manette Bluetooth.',
  },
  {
    id: 'megadrive',
    name: 'Mega Drive',
    shortName: 'MD',
    manufacturer: 'Sega',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.md', '.gen', '.smd'],
    accentColor: '#3b82f6',
    aspectRatio: '4 / 3',
    gamepadLayout: 'sega-6',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Mega Drive - Genesis',
    defaultDescription: 'Console Sega 16-bit avec pad 6 boutons (A/B/C/X/Y/Z) et Save States.',
  },
  {
    id: 'mastersystem',
    name: 'Master System',
    shortName: 'SMS',
    manufacturer: 'Sega',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.sms'],
    accentColor: '#06b6d4',
    aspectRatio: '4 / 3',
    gamepadLayout: 'nes-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Master System - Mark III',
    defaultDescription:
      'Classique Sega 8-bit émulé via Genesis Plus GX directement dans le navigateur.',
  },
  {
    id: 'gamegear',
    name: 'Game Gear',
    shortName: 'GG',
    manufacturer: 'Sega',
    engine: 'libretro',
    coreName: 'genesis_plus_gx',
    extensions: ['.gg'],
    accentColor: '#f59e0b',
    aspectRatio: '10 / 9',
    gamepadLayout: 'handheld-2',
    sramType: 'srm',
    supportsSaveStates: true,
    libretroThumbnailDir: 'Sega - Game Gear',
    defaultDescription: 'Portable couleur Sega — format compact taillé pour le jeu sur smartphone.',
  },
  {
    id: 'dos',
    name: 'MS-DOS',
    shortName: 'DOS',
    manufacturer: 'PC',
    engine: 'jsdos',
    extensions: ['.jsdos'],
    accentColor: '#00fff5',
    aspectRatio: '4 / 3',
    gamepadLayout: 'dos',
    supportsSaveStates: false,
    libretroThumbnailDir: 'DOS',
    defaultDescription:
      'Archive PC MS-DOS (.jsdos) avec sauvegarde disque persistante et clavier virtuel.',
  },
] as const

export const SYSTEM_MAP: Record<SystemId, SystemDefinition> = SYSTEMS.reduce(
  (acc, system) => {
    acc[system.id] = system
    return acc
  },
  {} as Record<SystemId, SystemDefinition>,
)

export const SUPPORTED_EXTENSIONS = SYSTEMS.flatMap((system) => system.extensions)

export const ACCEPT_ROM_FILES = SUPPORTED_EXTENSIONS.join(',')

export const getSystemDefinition = (id: SystemId): SystemDefinition => SYSTEM_MAP[id]

export const detectSystemFromFileName = (fileName: string): SystemId | null => {
  const lower = fileName.trim().toLowerCase()
  for (const system of SYSTEMS) {
    if (system.extensions.some((ext) => lower.endsWith(ext))) {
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
