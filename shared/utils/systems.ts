export const SUPPORTED_SYSTEM_IDS = [
  'gb',
  'gbc',
  'gba',
  'snes',
  'nes',
  'megadrive',
  'mastersystem',
  'gamegear',
  'sega32x',
  'ps1',
  'pce',
  'ngp',
  'wswan',
  'lynx',
  'arcade',
  'amiga',
  'dos',
] as const

export type SystemId = (typeof SUPPORTED_SYSTEM_IDS)[number]

export const SUPPORTED_SYSTEM_ID_SET: ReadonlySet<string> = new Set(SUPPORTED_SYSTEM_IDS)

export const isSupportedSystemId = (value: string | undefined): value is SystemId =>
  Boolean(value && SUPPORTED_SYSTEM_ID_SET.has(value))
