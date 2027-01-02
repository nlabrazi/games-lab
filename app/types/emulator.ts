import type { SystemId } from '../../shared/utils/systems'

export type { SystemId }

export type ChannelId = 'all' | SystemId

export type EngineKind = 'libretro' | 'jsdos'

export type LibretroCoreSource = 'nostalgist' | 'emulatorjs'

export type GamepadLayout =
  | 'handheld-2'
  | 'handheld-4'
  | 'snes-6'
  | 'nes-2'
  | 'sega-6'
  | 'ps1-10'
  | 'dos'

export type SaveSlotId = 'sram' | 'autosave' | 'slot-1' | 'slot-2' | 'slot-3' | 'dos'

export type SaveEncoding = 'gzip' | 'raw'

export interface BiosSpec {
  label: string
  accept: string
  examples: readonly string[]
  hint: string
}

export interface LocalBiosRecord {
  id: string
  systemId: SystemId
  fileName: string
  sizeBytes: number
  addedAt: string
  storageBackend: 'opfs' | 'idb'
}

export interface ChannelTheme {
  id: ChannelId
  channelCode: string
  name: string
  shortName: string
  manufacturer: string
  releaseYear: string
  accentColor: string
  ambientHex: string
  glowHex: string
  tagline: string
}

export interface SystemDefinition extends ChannelTheme {
  id: SystemId
  engine: EngineKind
  coreName?: string
  coreSource?: LibretroCoreSource
  coreOptions?: Record<string, string>
  extensions: readonly string[]
  aspectRatio: string
  gamepadLayout: GamepadLayout
  sramType?: 'srm' | 'sav'
  supportsSaveStates: boolean
  libretroThumbnailDir?: string
  biosSpec?: BiosSpec
}

export interface DosCustomShortcut {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
}

export type DosCyclesPreset = 'auto' | 'fixed 8000' | 'fixed 15000' | 'fixed 25000' | 'max'

export type DosMouseMode = 'direct' | 'trackpad'

export interface GameMetadataCandidate {
  id: string
  title: string
  description: string
  coverUrl?: string
  releaseYear?: number
  genres?: string[]
  source: 'igdb' | 'wikipedia-fr' | 'wikipedia-en'
}

export interface CloudLibraryEntry {
  gameHash: string
  linkedHashes?: string[]
  title: string
  systemId: SystemId
  fileName: string
  sizeBytes: number
  description?: string
  coverUrl?: string
  fallbackCoverUrl?: string
  releaseYear?: number
  genres?: string[]
  metadataValidated?: boolean
  favorite: boolean
  addedAt: string
  lastPlayedAt: string | null
  playTimeSeconds: number
  updatedAt: string
  dosExecutable?: string
  dosExecutables?: string[]
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosCycles?: DosCyclesPreset
  dosMouseMode?: DosMouseMode
  dosShortcuts?: DosCustomShortcut[]
  cloudSaveSlots?: SaveSlotId[]
  cloudSaveUpdatedAt?: string
}

export interface GameCatalogEntry {
  gameHash: string
  linkedHashes?: string[]
  title: string
  systemId: SystemId
  description?: string
  coverUrl?: string
  fallbackCoverUrl?: string
  releaseYear?: number
  genres?: string[]
  dosExecutable?: string
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosCycles?: DosCyclesPreset
  dosMouseMode?: DosMouseMode
  dosShortcuts?: DosCustomShortcut[]
  validatedAt: string
  updatedAt: string
}

export interface CloudLinkSuggestion {
  localGame: LibraryGame
  candidate: CloudLibraryEntry
}

export interface LibraryGame {
  id: string
  gameHash: string
  saveKey?: string
  title: string
  description?: string
  descriptionChecked?: boolean
  metadataValidated?: boolean
  coverUrl?: string
  fallbackCoverUrl?: string
  releaseYear?: number
  genres?: string[]
  fileName: string
  systemId: SystemId
  sizeBytes: number
  addedAt: string
  lastPlayedAt: string | null
  updatedAt?: string
  favorite: boolean
  storageBackend: 'opfs' | 'idb' | 'cloud'
  romAvailable?: boolean
  cloudSaveSlots?: SaveSlotId[]
  cloudSaveUpdatedAt?: string
  playTimeSeconds: number
  dosExecutable?: string
  dosExecutables?: string[]
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosCycles?: DosCyclesPreset
  dosMouseMode?: DosMouseMode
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
