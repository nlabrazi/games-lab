import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { H3Event } from 'h3'
import { SUPPORTED_SYSTEM_ID_SET } from '../../shared/utils/systems'
import { isLocalCoverUrl } from './cover-storage'
import { resolveSavesRoot } from './save-storage'

const CATALOG_FILE_NAME = 'game-catalog.json'
const MAX_CATALOG_ENTRIES = 1000
const GAME_HASH_PATTERN = /^[a-f0-9]{16,64}$/
const ALLOWED_DOS_CYCLES = new Set(['auto', 'fixed 8000', 'fixed 15000', 'fixed 25000', 'max'])
const ALLOWED_DOS_MOUSE_MODES = new Set(['direct', 'trackpad'])

export interface CatalogDosShortcut {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
}

export interface GameCatalogEntry {
  gameHash: string
  linkedHashes?: string[]
  title: string
  systemId: string
  description?: string
  coverUrl?: string
  fallbackCoverUrl?: string
  releaseYear?: number
  genres?: string[]
  dosExecutable?: string
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosCycles?: string
  dosMouseMode?: string
  dosShortcuts?: CatalogDosShortcut[]
  validatedAt: string
  updatedAt: string
}

export interface CatalogUpsertSource {
  gameHash: string
  linkedHashes?: string[]
  title: string
  systemId: string
  description?: string
  coverUrl?: string
  fallbackCoverUrl?: string
  releaseYear?: number
  genres?: string[]
  metadataValidated?: boolean
  dosExecutable?: string
  dosAutoexec?: string
  dosMountCdrom?: boolean
  dosCycles?: string
  dosMouseMode?: string
  dosShortcuts?: CatalogDosShortcut[]
  updatedAt: string
}

interface StoredCatalogFile {
  version: 1
  entries: Record<string, GameCatalogEntry>
}

const catalogFileLocks = new Map<string, Promise<void>>()

const withCatalogLock = async <T>(filePath: string, fn: () => Promise<T>): Promise<T> => {
  const previous = catalogFileLocks.get(filePath) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  const chained = previous.then(() => current)
  catalogFileLocks.set(filePath, chained)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (catalogFileLocks.get(filePath) === chained) {
      catalogFileLocks.delete(filePath)
    }
  }
}

const sanitizeText = (value: unknown, maxLength: number): string | undefined => {
  if (typeof value !== 'string') return undefined
  const cleaned = value
    .replace(/[\r\t]/g, ' ')
    .trim()
    .slice(0, maxLength)
  return cleaned || undefined
}

const sanitizeMultilineText = (value: unknown, maxLength: number): string | undefined => {
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(/\r/g, '').trim().slice(0, maxLength)
  return cleaned || undefined
}

const sanitizeCatalogCoverUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (isLocalCoverUrl(trimmed)) return trimmed
  if (trimmed.length <= 2048 && (trimmed.startsWith('https://') || trimmed.startsWith('http://'))) {
    return trimmed
  }
  if (trimmed.length <= 65_536 && trimmed.startsWith('data:image/')) {
    return trimmed
  }
  return undefined
}

const sanitizeIsoDate = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback
}

const sanitizeLinkedHashes = (value: unknown, primaryHash: string): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const unique = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.trim().toLowerCase()
    if (clean && clean !== primaryHash && GAME_HASH_PATTERN.test(clean)) {
      unique.add(clean)
      if (unique.size >= 16) break
    }
  }
  return unique.size > 0 ? Array.from(unique) : undefined
}

const sanitizeShortcuts = (value: unknown): CatalogDosShortcut[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const cleaned: CatalogDosShortcut[] = []
  for (const item of value.slice(0, 16)) {
    if (!item || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const id = sanitizeText(raw.id, 64)
    const label = sanitizeText(raw.label, 32)
    const key = sanitizeText(raw.key, 32)
    const code = sanitizeText(raw.code, 32)
    const keyCode =
      typeof raw.keyCode === 'number' &&
      Number.isInteger(raw.keyCode) &&
      raw.keyCode >= 0 &&
      raw.keyCode <= 255
        ? raw.keyCode
        : null
    if (id && label && key && code && keyCode !== null) {
      cleaned.push({ id, label, keyCode, key, code })
    }
  }
  return cleaned.length > 0 ? cleaned : undefined
}

const sanitizeCatalogEntry = (input: unknown): GameCatalogEntry | null => {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>

  const gameHash = typeof raw.gameHash === 'string' ? raw.gameHash.trim().toLowerCase() : ''
  if (!GAME_HASH_PATTERN.test(gameHash)) return null

  const systemId = typeof raw.systemId === 'string' ? raw.systemId.trim() : ''
  if (!SUPPORTED_SYSTEM_ID_SET.has(systemId)) return null

  const title = sanitizeText(raw.title, 140)
  if (!title) return null

  const now = new Date().toISOString()
  const releaseYear =
    typeof raw.releaseYear === 'number' &&
    Number.isInteger(raw.releaseYear) &&
    raw.releaseYear >= 1970 &&
    raw.releaseYear <= 2035
      ? raw.releaseYear
      : undefined
  const genres = Array.isArray(raw.genres)
    ? raw.genres
        .map((g) => sanitizeText(g, 32))
        .filter((g): g is string => Boolean(g))
        .slice(0, 4)
    : undefined

  return {
    gameHash,
    linkedHashes: sanitizeLinkedHashes(raw.linkedHashes, gameHash),
    title,
    systemId,
    description: sanitizeText(raw.description, 600),
    coverUrl: sanitizeCatalogCoverUrl(raw.coverUrl),
    fallbackCoverUrl: sanitizeCatalogCoverUrl(raw.fallbackCoverUrl),
    releaseYear,
    genres: genres && genres.length > 0 ? genres : undefined,
    dosExecutable: sanitizeText(raw.dosExecutable, 180),
    dosAutoexec: sanitizeMultilineText(raw.dosAutoexec, 1000),
    dosMountCdrom: typeof raw.dosMountCdrom === 'boolean' ? raw.dosMountCdrom : undefined,
    dosCycles:
      typeof raw.dosCycles === 'string' && ALLOWED_DOS_CYCLES.has(raw.dosCycles.trim())
        ? raw.dosCycles.trim()
        : undefined,
    dosMouseMode:
      typeof raw.dosMouseMode === 'string' && ALLOWED_DOS_MOUSE_MODES.has(raw.dosMouseMode.trim())
        ? raw.dosMouseMode.trim()
        : undefined,
    dosShortcuts: sanitizeShortcuts(raw.dosShortcuts),
    validatedAt: sanitizeIsoDate(raw.validatedAt, now),
    updatedAt: sanitizeIsoDate(raw.updatedAt, now),
  }
}

export const hasValidatedCatalogData = (source: CatalogUpsertSource): boolean =>
  Boolean(
    source.metadataValidated ||
      source.coverUrl ||
      source.description ||
      source.releaseYear !== undefined ||
      (source.genres && source.genres.length > 0),
  )

const resolveCatalogFilePath = (event: H3Event): string =>
  resolve(resolveSavesRoot(event), CATALOG_FILE_NAME)

const readStoredCatalogUnlocked = async (filePath: string): Promise<StoredCatalogFile> => {
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredCatalogFile>
    const entries: Record<string, GameCatalogEntry> = {}
    if (parsed.entries && typeof parsed.entries === 'object') {
      for (const value of Object.values(parsed.entries)) {
        const clean = sanitizeCatalogEntry(value)
        if (clean) {
          entries[clean.gameHash] = clean
        }
      }
    }
    return { version: 1, entries }
  } catch {
    return { version: 1, entries: {} }
  }
}

const writeStoredCatalogUnlocked = async (
  filePath: string,
  data: StoredCatalogFile,
): Promise<void> => {
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = resolve(dirname(filePath), `.${CATALOG_FILE_NAME}.${randomUUID()}.tmp`)
  try {
    await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
}

const mergeCatalogEntry = (
  existing: GameCatalogEntry | undefined,
  incoming: GameCatalogEntry,
): GameCatalogEntry => {
  if (!existing) return incoming

  const incomingTime = Date.parse(incoming.updatedAt) || 0
  const existingTime = Date.parse(existing.updatedAt) || 0
  const primary = incomingTime >= existingTime ? incoming : existing
  const secondary = incomingTime >= existingTime ? existing : incoming

  const aliases = new Set<string>()
  for (const hash of [...(existing.linkedHashes ?? []), ...(incoming.linkedHashes ?? [])]) {
    if (hash !== primary.gameHash && GAME_HASH_PATTERN.test(hash)) {
      aliases.add(hash)
    }
  }

  // Prefer durable local /api/covers/... URL when primary only carries an external URL and hasn't replaced it
  const resolvedCover =
    primary.coverUrl && isLocalCoverUrl(primary.coverUrl)
      ? primary.coverUrl
      : (primary.coverUrl ?? secondary.coverUrl)

  return {
    ...secondary,
    ...primary,
    linkedHashes: aliases.size > 0 ? Array.from(aliases).slice(0, 16) : undefined,
    description: primary.description ?? secondary.description,
    coverUrl: resolvedCover,
    fallbackCoverUrl: primary.fallbackCoverUrl ?? secondary.fallbackCoverUrl,
    releaseYear: primary.releaseYear ?? secondary.releaseYear,
    genres: primary.genres ?? secondary.genres,
    validatedAt:
      existing.validatedAt.localeCompare(incoming.validatedAt) <= 0
        ? existing.validatedAt
        : incoming.validatedAt,
    updatedAt: incomingTime >= existingTime ? incoming.updatedAt : existing.updatedAt,
  }
}

export const lookupCatalogEntry = async (
  event: H3Event,
  gameHash: string,
): Promise<GameCatalogEntry | null> => {
  const cleanHash = gameHash.trim().toLowerCase()
  if (!GAME_HASH_PATTERN.test(cleanHash)) return null

  const filePath = resolveCatalogFilePath(event)
  const stored = await readStoredCatalogUnlocked(filePath)

  const exact = stored.entries[cleanHash]
  if (exact) return exact

  for (const entry of Object.values(stored.entries)) {
    if (entry.linkedHashes?.includes(cleanHash)) {
      return entry
    }
  }
  return null
}

export const upsertCatalogEntries = async (
  event: H3Event,
  sources: readonly CatalogUpsertSource[],
): Promise<void> => {
  const validatedSources = sources.filter(hasValidatedCatalogData)
  if (validatedSources.length === 0) return

  const filePath = resolveCatalogFilePath(event)
  await withCatalogLock(filePath, async () => {
    const stored = await readStoredCatalogUnlocked(filePath)
    let changed = false

    for (const source of validatedSources) {
      const clean = sanitizeCatalogEntry({
        ...source,
        validatedAt: source.updatedAt,
      })
      if (!clean) continue

      stored.entries[clean.gameHash] = mergeCatalogEntry(stored.entries[clean.gameHash], clean)
      changed = true
    }

    if (!changed) return

    const sorted = Object.values(stored.entries)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_CATALOG_ENTRIES)

    const bounded: Record<string, GameCatalogEntry> = {}
    for (const entry of sorted) {
      bounded[entry.gameHash] = entry
    }

    await writeStoredCatalogUnlocked(filePath, { version: 1, entries: bounded })
  })
}
