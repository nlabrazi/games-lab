import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createError, type H3Event } from 'h3'
import { SUPPORTED_SYSTEM_ID_SET } from '../../shared/utils/systems'
import { isLocalCoverUrl, MAX_COVER_DATA_URL_LENGTH, materializeCoverUrl } from './cover-storage'
import { lookupCatalogEntry, upsertCatalogEntries } from './game-catalog'
import {
  listAllCloudSaves,
  resolveSavesRoot,
  type SaveSlotId,
  syncGameSaveDirectoryName,
} from './save-storage'

const LIBRARY_FILE_NAME = 'library-history.json'
const MAX_LIBRARY_ENTRIES = 500
const MAX_EXTERNAL_COVER_URL_LENGTH = 2048
const GAME_HASH_PATTERN = /^[a-f0-9]{16,64}$/
const ALLOWED_SYSTEM_IDS = SUPPORTED_SYSTEM_ID_SET
const ALLOWED_DOS_CYCLES = new Set(['auto', 'fixed 8000', 'fixed 15000', 'fixed 25000', 'max'])
const ALLOWED_DOS_MOUSE_MODES = new Set(['direct', 'trackpad'])

const libraryFileLocks = new Map<string, Promise<void>>()

const withLibraryLock = async <T>(filePath: string, fn: () => Promise<T>): Promise<T> => {
  const previous = libraryFileLocks.get(filePath) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  const chained = previous.then(() => current)
  libraryFileLocks.set(filePath, chained)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (libraryFileLocks.get(filePath) === chained) {
      libraryFileLocks.delete(filePath)
    }
  }
}

export interface CloudDosShortcut {
  id: string
  label: string
  keyCode: number
  key: string
  code: string
}

export interface CloudLibraryEntry {
  gameHash: string
  linkedHashes?: string[]
  title: string
  systemId: string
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
  dosCycles?: string
  dosMouseMode?: string
  dosShortcuts?: CloudDosShortcut[]
  cloudSaveSlots?: SaveSlotId[]
  cloudSaveUpdatedAt?: string
}

interface StoredLibraryFile {
  version: 1
  entries: Record<string, CloudLibraryEntry>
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

const sanitizeCoverUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (isLocalCoverUrl(trimmed)) return trimmed
  if (
    trimmed.length <= MAX_EXTERNAL_COVER_URL_LENGTH &&
    (trimmed.startsWith('https://') || trimmed.startsWith('http://'))
  ) {
    return trimmed
  }
  if (trimmed.length <= MAX_COVER_DATA_URL_LENGTH && trimmed.startsWith('data:image/')) {
    return trimmed
  }
  return undefined
}

const sanitizeIsoDate = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') return fallback
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback
}

const sanitizeShortcuts = (value: unknown): CloudDosShortcut[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const cleaned: CloudDosShortcut[] = []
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

export const sanitizeLibraryEntry = (input: unknown): CloudLibraryEntry | null => {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>

  const gameHash = typeof raw.gameHash === 'string' ? raw.gameHash.trim().toLowerCase() : ''
  if (!GAME_HASH_PATTERN.test(gameHash)) return null

  const systemId = typeof raw.systemId === 'string' ? raw.systemId.trim() : ''
  if (!ALLOWED_SYSTEM_IDS.has(systemId)) return null

  const now = new Date().toISOString()
  const title = sanitizeText(raw.title, 140) ?? 'Jeu sans titre'
  const fileName = sanitizeText(raw.fileName, 220) ?? `${title}.${systemId}`
  const sizeBytes =
    typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
      ? Math.min(Math.round(raw.sizeBytes), 4 * 1024 * 1024 * 1024)
      : 0
  const playTimeSeconds =
    typeof raw.playTimeSeconds === 'number' &&
    Number.isFinite(raw.playTimeSeconds) &&
    raw.playTimeSeconds >= 0
      ? Math.min(Math.round(raw.playTimeSeconds), 365 * 24 * 3600)
      : 0

  const dosExecutables = Array.isArray(raw.dosExecutables)
    ? raw.dosExecutables
        .map((exe) => sanitizeText(exe, 180))
        .filter((exe): exe is string => Boolean(exe))
        .slice(0, 64)
    : undefined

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

  const linkedHashes = sanitizeLinkedHashes(raw.linkedHashes, gameHash)

  return {
    gameHash,
    linkedHashes,
    title,
    systemId,
    fileName,
    sizeBytes,
    description: sanitizeText(raw.description, 600),
    coverUrl: sanitizeCoverUrl(raw.coverUrl),
    fallbackCoverUrl: sanitizeCoverUrl(raw.fallbackCoverUrl),
    releaseYear,
    genres: genres && genres.length > 0 ? genres : undefined,
    metadataValidated:
      typeof raw.metadataValidated === 'boolean' ? raw.metadataValidated : undefined,
    favorite: Boolean(raw.favorite),
    addedAt: sanitizeIsoDate(raw.addedAt, now),
    lastPlayedAt:
      raw.lastPlayedAt === null || raw.lastPlayedAt === undefined
        ? null
        : sanitizeIsoDate(raw.lastPlayedAt, now),
    playTimeSeconds,
    updatedAt: sanitizeIsoDate(raw.updatedAt, now),
    dosExecutable: sanitizeText(raw.dosExecutable, 180),
    dosExecutables: dosExecutables && dosExecutables.length > 0 ? dosExecutables : undefined,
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
  }
}

const resolveLibraryFilePath = (event: H3Event): string =>
  resolve(resolveSavesRoot(event), LIBRARY_FILE_NAME)

const readStoredLibrary = async (event: H3Event): Promise<StoredLibraryFile> => {
  const filePath = resolveLibraryFilePath(event)
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<StoredLibraryFile>
    const entries: Record<string, CloudLibraryEntry> = {}
    if (parsed.entries && typeof parsed.entries === 'object') {
      for (const value of Object.values(parsed.entries)) {
        const clean = sanitizeLibraryEntry(value)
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

const writeStoredLibrary = async (event: H3Event, data: StoredLibraryFile): Promise<void> => {
  const filePath = resolveLibraryFilePath(event)
  await mkdir(dirname(filePath), { recursive: true })
  const tmpPath = resolve(dirname(filePath), `.${LIBRARY_FILE_NAME}.${randomUUID()}.tmp`)

  try {
    await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
    await rename(tmpPath, filePath)
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
}

const mergeEntry = (
  existing: CloudLibraryEntry | undefined,
  incoming: CloudLibraryEntry,
): CloudLibraryEntry => {
  if (!existing) return incoming

  const incomingTime = Date.parse(incoming.updatedAt) || 0
  const existingTime = Date.parse(existing.updatedAt) || 0
  const primary = incomingTime >= existingTime ? incoming : existing
  const secondary = incomingTime >= existingTime ? existing : incoming

  // Never let an unvalidated raw import overwrite already-validated metadata (title/cover/desc)
  const existingIsValidated = Boolean(
    existing.metadataValidated || existing.coverUrl || existing.description,
  )
  const incomingIsUnvalidated = incoming.metadataValidated === false
  const preserveExistingMetadata = existingIsValidated && incomingIsUnvalidated

  const latestLastPlayed =
    primary.lastPlayedAt && secondary.lastPlayedAt
      ? primary.lastPlayedAt.localeCompare(secondary.lastPlayedAt) >= 0
        ? primary.lastPlayedAt
        : secondary.lastPlayedAt
      : (primary.lastPlayedAt ?? secondary.lastPlayedAt)

  const mergedAliases = new Set<string>()
  for (const hash of [...(existing.linkedHashes ?? []), ...(incoming.linkedHashes ?? [])]) {
    if (hash !== primary.gameHash && GAME_HASH_PATTERN.test(hash)) {
      mergedAliases.add(hash)
    }
  }
  const linkedHashes = mergedAliases.size > 0 ? Array.from(mergedAliases).slice(0, 16) : undefined

  const metaPrimary = preserveExistingMetadata ? existing : primary
  const metaSecondary = preserveExistingMetadata ? incoming : secondary

  return {
    ...secondary,
    ...primary,
    title: metaPrimary.title,
    linkedHashes,
    description: metaPrimary.description ?? metaSecondary.description,
    coverUrl: metaPrimary.coverUrl ?? metaSecondary.coverUrl,
    fallbackCoverUrl: metaPrimary.fallbackCoverUrl ?? metaSecondary.fallbackCoverUrl,
    releaseYear: metaPrimary.releaseYear ?? metaSecondary.releaseYear,
    genres: metaPrimary.genres ?? metaSecondary.genres,
    metadataValidated:
      existing.metadataValidated || incoming.metadataValidated
        ? true
        : (primary.metadataValidated ?? secondary.metadataValidated),
    lastPlayedAt: latestLastPlayed,
    playTimeSeconds: Math.max(existing.playTimeSeconds, incoming.playTimeSeconds),
    addedAt:
      existing.addedAt.localeCompare(incoming.addedAt) <= 0 ? existing.addedAt : incoming.addedAt,
    updatedAt: incomingTime >= existingTime ? incoming.updatedAt : existing.updatedAt,
  }
}

const sortEntries = (entries: CloudLibraryEntry[]): CloudLibraryEntry[] =>
  entries.sort((a, b) => {
    const aTime = a.lastPlayedAt ?? a.cloudSaveUpdatedAt ?? a.addedAt
    const bTime = b.lastPlayedAt ?? b.cloudSaveUpdatedAt ?? b.addedAt
    return bTime.localeCompare(aTime)
  })

export const listCloudLibrary = async (event: H3Event): Promise<CloudLibraryEntry[]> => {
  const [stored, allSaves] = await Promise.all([
    readStoredLibrary(event),
    listAllCloudSaves(event).catch(() => []),
  ])

  const savesByGame = new Map<
    string,
    {
      slots: SaveSlotId[]
      latestUpdatedAt: string
      gameTitle?: string
      systemId?: string
    }
  >()

  for (const save of allSaves) {
    const bucket = savesByGame.get(save.gameHash)
    if (bucket) {
      if (!bucket.slots.includes(save.slot)) {
        bucket.slots.push(save.slot)
      }
      if (save.updatedAt > bucket.latestUpdatedAt) {
        bucket.latestUpdatedAt = save.updatedAt
      }
      bucket.gameTitle ??= save.gameTitle
      bucket.systemId ??= save.systemId
    } else {
      savesByGame.set(save.gameHash, {
        slots: [save.slot],
        latestUpdatedAt: save.updatedAt,
        gameTitle: save.gameTitle,
        systemId: save.systemId,
      })
    }
  }

  const merged = new Map<string, CloudLibraryEntry>()

  for (const entry of Object.values(stored.entries)) {
    const saveInfo = savesByGame.get(entry.gameHash)
    if (saveInfo) {
      await syncGameSaveDirectoryName(event, entry.gameHash, {
        gameTitle: entry.title,
        systemId: entry.systemId,
      }).catch(() => undefined)
    }
    merged.set(entry.gameHash, {
      ...entry,
      cloudSaveSlots: saveInfo?.slots,
      cloudSaveUpdatedAt: saveInfo?.latestUpdatedAt,
    })
  }

  // Also expose games that have cloud saves even if library-history.json hasn't recorded them yet
  for (const [gameHash, saveInfo] of savesByGame.entries()) {
    if (merged.has(gameHash)) continue
    const rawCatalogHit = await lookupCatalogEntry(event, gameHash).catch(() => null)
    const catalogHit = rawCatalogHit?.gameHash === gameHash ? rawCatalogHit : null
    const systemId =
      catalogHit?.systemId && ALLOWED_SYSTEM_IDS.has(catalogHit.systemId)
        ? catalogHit.systemId
        : saveInfo.systemId && ALLOWED_SYSTEM_IDS.has(saveInfo.systemId)
          ? saveInfo.systemId
          : 'snes'
    const title =
      catalogHit?.title ?? sanitizeText(saveInfo.gameTitle, 140) ?? `Jeu (${gameHash.slice(0, 8)})`
    merged.set(gameHash, {
      gameHash,
      linkedHashes: catalogHit?.linkedHashes,
      title,
      systemId,
      fileName: `${title}.${systemId === 'dos' ? 'zip' : systemId}`,
      sizeBytes: 0,
      description: catalogHit?.description,
      coverUrl: catalogHit?.coverUrl,
      fallbackCoverUrl: catalogHit?.fallbackCoverUrl,
      releaseYear: catalogHit?.releaseYear,
      genres: catalogHit?.genres,
      metadataValidated: catalogHit ? true : undefined,
      favorite: false,
      addedAt: saveInfo.latestUpdatedAt,
      lastPlayedAt: saveInfo.latestUpdatedAt,
      playTimeSeconds: 0,
      updatedAt: catalogHit?.updatedAt ?? saveInfo.latestUpdatedAt,
      dosExecutable: catalogHit?.dosExecutable,
      dosAutoexec: catalogHit?.dosAutoexec,
      dosMountCdrom: catalogHit?.dosMountCdrom,
      dosCycles: catalogHit?.dosCycles,
      dosMouseMode: catalogHit?.dosMouseMode,
      dosShortcuts: catalogHit?.dosShortcuts,
      cloudSaveSlots: saveInfo.slots,
      cloudSaveUpdatedAt: saveInfo.latestUpdatedAt,
    })
  }

  return sortEntries(Array.from(merged.values()))
}

export const upsertCloudLibraryEntries = async (
  event: H3Event,
  rawEntries: unknown,
): Promise<CloudLibraryEntry[]> => {
  if (!Array.isArray(rawEntries)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Liste de jeux invalide',
    })
  }
  if (rawEntries.length > MAX_LIBRARY_ENTRIES) {
    throw createError({
      statusCode: 413,
      statusMessage: `Trop de jeux envoyés (maximum ${MAX_LIBRARY_ENTRIES})`,
    })
  }

  const sanitizedEntries = rawEntries
    .map((raw) => sanitizeLibraryEntry(raw))
    .filter((clean): clean is CloudLibraryEntry => Boolean(clean))

  // Materialize remote/uploaded covers to local persistent storage before taking the JSON write lock
  const materializedEntries = await Promise.all(
    sanitizedEntries.map(async (clean) => {
      const localCoverUrl = await materializeCoverUrl(event, clean.coverUrl)
      const localFallbackCoverUrl = localCoverUrl
        ? clean.fallbackCoverUrl
        : await materializeCoverUrl(event, clean.fallbackCoverUrl)
      return {
        ...clean,
        coverUrl: localCoverUrl,
        fallbackCoverUrl: localFallbackCoverUrl,
      }
    }),
  )

  const filePath = resolveLibraryFilePath(event)
  const mergedForCatalog: CloudLibraryEntry[] = []

  await withLibraryLock(filePath, async () => {
    const stored = await readStoredLibrary(event)

    for (const incoming of materializedEntries) {
      let baseEntry = incoming
      if (!stored.entries[incoming.gameHash] && incoming.metadataValidated === false) {
        const catalogHit = await lookupCatalogEntry(event, incoming.gameHash).catch(() => null)
        if (catalogHit) {
          baseEntry = {
            ...incoming,
            title: catalogHit.title,
            description: incoming.description ?? catalogHit.description,
            coverUrl: incoming.coverUrl ?? catalogHit.coverUrl,
            fallbackCoverUrl: incoming.fallbackCoverUrl ?? catalogHit.fallbackCoverUrl,
            releaseYear: incoming.releaseYear ?? catalogHit.releaseYear,
            genres: incoming.genres ?? catalogHit.genres,
            metadataValidated: true,
            dosExecutable: incoming.dosExecutable ?? catalogHit.dosExecutable,
            dosAutoexec: incoming.dosAutoexec ?? catalogHit.dosAutoexec,
            dosMountCdrom: incoming.dosMountCdrom ?? catalogHit.dosMountCdrom,
            dosCycles: incoming.dosCycles ?? catalogHit.dosCycles,
            dosMouseMode: incoming.dosMouseMode ?? catalogHit.dosMouseMode,
            dosShortcuts: incoming.dosShortcuts ?? catalogHit.dosShortcuts,
          }
        }
      }

      const merged = mergeEntry(stored.entries[incoming.gameHash], baseEntry)
      stored.entries[incoming.gameHash] = merged
      mergedForCatalog.push(merged)
    }

    // Enforce overall cap by keeping the most recently updated/played entries
    const allClean = sortEntries(Object.values(stored.entries)).slice(0, MAX_LIBRARY_ENTRIES)
    const bounded: Record<string, CloudLibraryEntry> = {}
    for (const entry of allClean) {
      bounded[entry.gameHash] = entry
    }

    await writeStoredLibrary(event, { version: 1, entries: bounded })
  })

  await upsertCatalogEntries(event, mergedForCatalog)
  return listCloudLibrary(event)
}

export const deleteCloudLibraryEntry = async (
  event: H3Event,
  gameHash: string,
): Promise<boolean> => {
  const cleanHash = gameHash.trim().toLowerCase()
  if (!GAME_HASH_PATTERN.test(cleanHash)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Empreinte de jeu invalide',
    })
  }

  const filePath = resolveLibraryFilePath(event)
  return withLibraryLock(filePath, async () => {
    const stored = await readStoredLibrary(event)
    if (!stored.entries[cleanHash]) {
      return false
    }

    delete stored.entries[cleanHash]
    await writeStoredLibrary(event, stored)
    return true
  })
}
