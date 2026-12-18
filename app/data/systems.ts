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
