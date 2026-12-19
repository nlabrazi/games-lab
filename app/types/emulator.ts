export type SystemId =
  | 'gb'
  | 'gbc'
  | 'gba'
  | 'snes'
  | 'nes'
  | 'megadrive'
  | 'mastersystem'
  | 'gamegear'
  | 'dos'

export type EngineKind = 'libretro' | 'jsdos'

export type GamepadLayout = 'handheld-2' | 'handheld-4' | 'snes-6' | 'nes-2' | 'sega-6' | 'dos'

export type SaveSlotId = 'sram' | 'autosave' | 'slot-1' | 'slot-2' | 'slot-3' | 'dos'

export type SaveEncoding = 'gzip' | 'raw'

export interface SystemDefinition {
  id: SystemId
  name: string
  shortName: string
  manufacturer: string
  engine: EngineKind
  coreName?: string
  extensions: readonly string[]
  accentColor: string
  aspectRatio: string
  gamepadLayout: GamepadLayout
  sramType?: 'srm' | 'sav'
  supportsSaveStates: boolean
  libretroThumbnailDir?: string
}

export interface DosCustomShortcut {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
}

export interface LibraryGame {
  id: string
  gameHash: string
  title: string
  description?: string
  descriptionChecked?: boolean
  coverUrl?: string
  fallbackCoverUrl?: string
  fileName: string
  systemId: SystemId
  sizeBytes: number
  addedAt: string
  lastPlayedAt: string | null
  favorite: boolean
  storageBackend: 'opfs' | 'idb'
  playTimeSeconds: number
  dosExecutable?: string
  dosExecutables?: string[]
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosShortcuts?: DosCustomShortcut[]
}

export interface LocalSaveRecord {
  key: string
  gameHash: string
  slot: SaveSlotId
  data: Uint8Array
  sha256: string
  updatedAt: string
  sizeBytes: number
  thumbnailDataUrl?: string
  syncedSha256?: string
  syncedAt?: string
}

export interface CloudSaveMeta {
  gameHash: string
  slot: SaveSlotId
  size: number
  sha256: string
  updatedAt: string
  encoding: SaveEncoding
  gameTitle?: string
  systemId?: string
}

export type SlotSyncStatus =
  | 'in-sync'
  | 'local-only'
  | 'cloud-only'
  | 'local-ahead'
  | 'cloud-ahead'
  | 'conflict'

export interface SlotSyncSummary {
  slot: SaveSlotId
  status: SlotSyncStatus
  local: LocalSaveRecord | null
  cloud: CloudSaveMeta | null
}

export interface StorageUsageEstimate {
  usageBytes: number
  quotaBytes: number
  libraryBytes: number
  persisted: boolean
}
