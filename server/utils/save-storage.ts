import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import process from 'node:process'
import { createError, type H3Event } from 'h3'
import { SUPPORTED_SYSTEM_ID_SET } from '../../shared/utils/systems'

export const ALLOWED_SAVE_SLOTS = ['sram', 'autosave', 'slot-1', 'slot-2', 'slot-3', 'dos'] as const
export type SaveSlotId = (typeof ALLOWED_SAVE_SLOTS)[number]

const SLOT_MAX_BYTES: Record<SaveSlotId, number> = {
  sram: 2 * 1024 * 1024, // 2 MB
  autosave: 16 * 1024 * 1024, // 16 MB
  'slot-1': 16 * 1024 * 1024,
  'slot-2': 16 * 1024 * 1024,
  'slot-3': 16 * 1024 * 1024,
  dos: 35 * 1024 * 1024, // 35 MB
}

const GAME_HASH_PATTERN = /^[a-f0-9]{16,64}$/
const SAFE_DIR_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const READABLE_DIR_HASH_SUFFIX = /-([a-f0-9]{8,16})$/
const ALLOWED_SLOT_SET = new Set<string>(ALLOWED_SAVE_SLOTS)

export type SaveEncoding = 'gzip' | 'raw'

export interface CloudSaveSlotMeta {
  gameHash: string
  slot: SaveSlotId
  size: number
  sha256: string
  updatedAt: string
  encoding: SaveEncoding
  gameTitle?: string
  systemId?: string
}

interface DirectoryIdentity {
  gameHash: string
  gameTitle?: string
  systemId?: string
  hasMetaFile: boolean
}

const gameDirectoryLocks = new Map<string, Promise<void>>()

const withGameLock = async <T>(gameHash: string, fn: () => Promise<T>): Promise<T> => {
  const previous = gameDirectoryLocks.get(gameHash) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  const chained = previous.then(() => current)
  gameDirectoryLocks.set(gameHash, chained)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (gameDirectoryLocks.get(gameHash) === chained) {
      gameDirectoryLocks.delete(gameHash)
    }
  }
}

export const validateGameHash = (value: string | undefined): string => {
  if (!value || value.includes('\0') || !GAME_HASH_PATTERN.test(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Empreinte de jeu invalide',
    })
  }
  return value
}

export const validateSaveSlot = (value: string | undefined): SaveSlotId => {
  if (!value || !ALLOWED_SLOT_SET.has(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Slot de sauvegarde invalide',
    })
  }
  return value as SaveSlotId
}

export const slugifySaveTitle = (title: string | undefined): string => {
  if (!title) return ''
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
}

const sanitizeSystemId = (value: string | undefined): string | undefined => {
  if (!value) return undefined
  const cleaned = value.trim().toLowerCase()
  return SUPPORTED_SYSTEM_ID_SET.has(cleaned) ? cleaned : undefined
}

const sanitizeOptionalLabel = (
  value: string | undefined,
  maxLength: number,
): string | undefined => {
  if (!value) return undefined
  const cleaned = value
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, maxLength)
  return cleaned || undefined
}

export const buildGameDirectoryName = (
  gameHash: string,
  options: { systemId?: string; gameTitle?: string; hashPrefixLength?: number } = {},
): string => {
  const cleanHash = validateGameHash(gameHash)
  const systemId = sanitizeSystemId(options.systemId)
  const slug = slugifySaveTitle(options.gameTitle)
  const prefixLength = Math.min(Math.max(options.hashPrefixLength ?? 8, 8), cleanHash.length)
  const hashSuffix = cleanHash.slice(0, prefixLength)

  const parts: string[] = []
  if (systemId) parts.push(systemId)
  if (slug) parts.push(slug)
  if (parts.length === 0) {
    return cleanHash
  }
  return `${parts.join('-')}-${hashSuffix}`
}

export const resolveSavesRoot = (event: H3Event): string => {
  const config = useRuntimeConfig(event)
  return resolve(
    process.env.NUXT_SAVES_DIR ??
      process.env.DOS_SAVES_DIR ??
      (typeof config.savesDir === 'string' ? config.savesDir : 'local/saves'),
  )
}

const assertWithinRoot = (rootDirectory: string, targetPath: string): string => {
  if (!targetPath.startsWith(`${rootDirectory}${sep}`)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Chemin de sauvegarde invalide',
    })
  }
  return targetPath
}

const computeSha256Hex = (payload: Uint8Array): string =>
  createHash('sha256').update(payload).digest('hex')

const readDirectoryIdentity = async (
  gameDirectory: string,
  dirName: string,
): Promise<DirectoryIdentity | null> => {
  const entries = await readdir(gameDirectory).catch(() => [])
  let detectedHash: string | null = null
  let gameTitle: string | undefined
  let systemId: string | undefined

  for (const entry of entries) {
    if (!entry.endsWith('.meta.json')) continue
    const slot = entry.slice(0, -'.meta.json'.length)
    if (!ALLOWED_SLOT_SET.has(slot)) continue
    try {
      const raw = await readFile(resolve(gameDirectory, entry), 'utf8')
      const parsed = JSON.parse(raw) as Partial<CloudSaveSlotMeta>
      if (typeof parsed.gameHash === 'string' && GAME_HASH_PATTERN.test(parsed.gameHash)) {
        detectedHash ??= parsed.gameHash
        if (!gameTitle && typeof parsed.gameTitle === 'string' && parsed.gameTitle.trim()) {
          gameTitle = parsed.gameTitle
        }
        if (!systemId && typeof parsed.systemId === 'string' && parsed.systemId.trim()) {
          systemId = parsed.systemId
        }
      }
    } catch {
      // Ignore corrupt meta files and keep inspecting remaining slots
    }
  }

  if (detectedHash) {
    return { gameHash: detectedHash, gameTitle, systemId, hasMetaFile: true }
  }

  if (GAME_HASH_PATTERN.test(dirName)) {
    const hasSaveBin = entries.some(
      (entry) => entry.endsWith('.bin') && ALLOWED_SLOT_SET.has(entry.slice(0, -4)),
    )
    if (hasSaveBin) {
      return { gameHash: dirName, hasMetaFile: false }
    }
  }

  return null
}

const findExistingGameDirectory = async (
  rootDirectory: string,
  cleanHash: string,
): Promise<{ path: string; name: string; identity: DirectoryIdentity } | null> => {
  const entries = await readdir(rootDirectory, { withFileTypes: true }).catch(() => [])
  let legacyMatch: { path: string; name: string; identity: DirectoryIdentity } | null = null

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (!SAFE_DIR_NAME_PATTERN.test(entry.name)) continue

    if (entry.name === cleanHash) {
      const candidatePath = assertWithinRoot(rootDirectory, resolve(rootDirectory, entry.name))
      const identity = (await readDirectoryIdentity(candidatePath, entry.name)) ?? {
        gameHash: cleanHash,
        hasMetaFile: false,
      }
      legacyMatch = { path: candidatePath, name: entry.name, identity }
      continue
    }

    const suffixMatch = READABLE_DIR_HASH_SUFFIX.exec(entry.name)
    if (!suffixMatch?.[1] || !cleanHash.startsWith(suffixMatch[1])) {
      continue
    }

    const candidatePath = assertWithinRoot(rootDirectory, resolve(rootDirectory, entry.name))
    const identity = await readDirectoryIdentity(candidatePath, entry.name)
    if (identity?.gameHash === cleanHash) {
      return { path: candidatePath, name: entry.name, identity }
    }
  }

  return legacyMatch
}

const resolveTargetGameDirectory = async (
  rootDirectory: string,
  cleanHash: string,
  options: { systemId?: string; gameTitle?: string } = {},
): Promise<{ path: string; name: string }> => {
  const candidates = [
    buildGameDirectoryName(cleanHash, { ...options, hashPrefixLength: 8 }),
    buildGameDirectoryName(cleanHash, { ...options, hashPrefixLength: 16 }),
    cleanHash,
  ]

  for (const dirName of candidates) {
    const candidatePath = assertWithinRoot(rootDirectory, resolve(rootDirectory, dirName))
    const existingStat = await stat(candidatePath).catch(() => null)
    if (!existingStat) {
      return { path: candidatePath, name: dirName }
    }
    if (!existingStat.isDirectory()) {
      continue
    }
    const identity = await readDirectoryIdentity(candidatePath, dirName)
    if (!identity || identity.gameHash === cleanHash) {
      return { path: candidatePath, name: dirName }
    }
  }

  return {
    path: assertWithinRoot(rootDirectory, resolve(rootDirectory, cleanHash)),
    name: cleanHash,
  }
}

const buildSlotPaths = (
  rootDirectory: string,
  gameDirectory: string,
  cleanHash: string,
  cleanSlot: SaveSlotId,
) => {
  const safeDir = assertWithinRoot(rootDirectory, gameDirectory)
  const dataPath = assertWithinRoot(rootDirectory, resolve(safeDir, `${cleanSlot}.bin`))
  const metaPath = assertWithinRoot(rootDirectory, resolve(safeDir, `${cleanSlot}.meta.json`))
  return {
    rootDirectory,
    gameDirectory: safeDir,
    dataPath,
    metaPath,
    gameHash: cleanHash,
    slot: cleanSlot,
  }
}

const getCloudSaveMetaFromDirectory = async (
  rootDirectory: string,
  gameDirectory: string,
  cleanHash: string,
  cleanSlot: SaveSlotId,
): Promise<CloudSaveSlotMeta | null> => {
  const paths = buildSlotPaths(rootDirectory, gameDirectory, cleanHash, cleanSlot)

  try {
    const rawMeta = await readFile(paths.metaPath, 'utf8')
    const parsed = JSON.parse(rawMeta) as Partial<CloudSaveSlotMeta>
    if (
      parsed.gameHash === paths.gameHash &&
      parsed.slot === paths.slot &&
      typeof parsed.sha256 === 'string' &&
      typeof parsed.size === 'number' &&
      typeof parsed.updatedAt === 'string'
    ) {
      return {
        gameHash: parsed.gameHash,
        slot: parsed.slot,
        size: parsed.size,
        sha256: parsed.sha256,
        updatedAt: parsed.updatedAt,
        encoding: parsed.encoding === 'gzip' ? 'gzip' : 'raw',
        gameTitle: parsed.gameTitle,
        systemId: parsed.systemId,
      }
    }
  } catch {
    // Fallback if .bin exists without meta.json
  }

  const fileStat = await stat(paths.dataPath).catch(() => null)
  if (!fileStat?.isFile()) {
    return null
  }

  const data = await readFile(paths.dataPath)
  return {
    gameHash: paths.gameHash,
    slot: paths.slot,
    size: data.byteLength,
    sha256: computeSha256Hex(data),
    updatedAt: fileStat.mtime.toISOString(),
    encoding: 'raw',
  }
}

const backfillMissingMetaFiles = async (
  rootDirectory: string,
  gameDirectory: string,
  cleanHash: string,
  metadata: { gameTitle?: string; systemId?: string },
): Promise<boolean> => {
  const entries = await readdir(gameDirectory).catch(() => [])
  let hasMeta = false

  for (const entry of entries) {
    if (!entry.endsWith('.bin')) continue
    const slotName = entry.slice(0, -4)
    if (!ALLOWED_SLOT_SET.has(slotName)) continue
    const slot = slotName as SaveSlotId
    const paths = buildSlotPaths(rootDirectory, gameDirectory, cleanHash, slot)
    const metaExists = Boolean(await stat(paths.metaPath).catch(() => null))
    if (metaExists) {
      hasMeta = true
      continue
    }
    const meta = await getCloudSaveMetaFromDirectory(rootDirectory, gameDirectory, cleanHash, slot)
    if (!meta) continue
    const enriched: CloudSaveSlotMeta = {
      ...meta,
      gameTitle: meta.gameTitle ?? sanitizeOptionalLabel(metadata.gameTitle, 120),
      systemId: meta.systemId ?? sanitizeSystemId(metadata.systemId),
    }
    const tmpMetaPath = resolve(gameDirectory, `.${slot}.${randomUUID()}.meta.tmp`)
    try {
      await writeFile(tmpMetaPath, JSON.stringify(enriched, null, 2), 'utf8')
      await rename(tmpMetaPath, paths.metaPath)
      hasMeta = true
    } catch {
      await rm(tmpMetaPath, { force: true }).catch(() => undefined)
    }
  }

  return hasMeta
}

const syncGameSaveDirectoryUnlocked = async (
  rootDirectory: string,
  cleanHash: string,
  options: { gameTitle?: string; systemId?: string } = {},
): Promise<string | null> => {
  const existing = await findExistingGameDirectory(rootDirectory, cleanHash)
  if (!existing) return null

  const gameTitle = sanitizeOptionalLabel(options.gameTitle, 120) ?? existing.identity.gameTitle
  const systemId =
    sanitizeSystemId(options.systemId) ?? sanitizeSystemId(existing.identity.systemId)
  if (!gameTitle && !systemId) {
    return existing.path
  }

  const target = await resolveTargetGameDirectory(rootDirectory, cleanHash, {
    gameTitle,
    systemId,
  })
  if (target.path === existing.path) {
    return existing.path
  }

  // Ensure at least one .meta.json stores the full gameHash before renaming away from <hash64>
  if (!existing.identity.hasMetaFile) {
    const backfilled = await backfillMissingMetaFiles(rootDirectory, existing.path, cleanHash, {
      gameTitle,
      systemId,
    })
    if (!backfilled) {
      return existing.path
    }
  }

  try {
    await rename(existing.path, target.path)
    return target.path
  } catch {
    return existing.path
  }
}

export const syncGameSaveDirectoryName = async (
  event: H3Event,
  gameHash: string,
  options: { gameTitle?: string; systemId?: string } = {},
): Promise<string | null> => {
  const cleanHash = validateGameHash(gameHash)
  const rootDirectory = resolveSavesRoot(event)
  return withGameLock(cleanHash, () =>
    syncGameSaveDirectoryUnlocked(rootDirectory, cleanHash, options),
  )
}

export const getCloudSaveMeta = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<CloudSaveSlotMeta | null> => {
  const cleanHash = validateGameHash(gameHash)
  const cleanSlot = validateSaveSlot(slot)
  const rootDirectory = resolveSavesRoot(event)
  const existing = await findExistingGameDirectory(rootDirectory, cleanHash)
  if (!existing) return null

  return getCloudSaveMetaFromDirectory(rootDirectory, existing.path, cleanHash, cleanSlot)
}

export const readCloudSave = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<{ data: Buffer; meta: CloudSaveSlotMeta } | null> => {
  const cleanHash = validateGameHash(gameHash)
  const cleanSlot = validateSaveSlot(slot)
  const rootDirectory = resolveSavesRoot(event)
  const existing = await findExistingGameDirectory(rootDirectory, cleanHash)
  if (!existing) return null

  const meta = await getCloudSaveMetaFromDirectory(
    rootDirectory,
    existing.path,
    cleanHash,
    cleanSlot,
  )
  if (!meta) return null

  const paths = buildSlotPaths(rootDirectory, existing.path, cleanHash, cleanSlot)
  const data = await readFile(paths.dataPath).catch(() => null)
  if (!data) return null

  return { data, meta }
}

export interface WriteCloudSaveOptions {
  encoding?: SaveEncoding
  gameTitle?: string
  systemId?: string
  expectedSha256?: string
}

export const writeCloudSave = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
  payload: Uint8Array,
  options: WriteCloudSaveOptions = {},
): Promise<CloudSaveSlotMeta> => {
  if (payload.byteLength === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Fichier de sauvegarde vide',
    })
  }

  const cleanHash = validateGameHash(gameHash)
  const cleanSlot = validateSaveSlot(slot)
  const maxBytes = SLOT_MAX_BYTES[cleanSlot]
  if (payload.byteLength > maxBytes) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Fichier de sauvegarde trop volumineux pour ce slot',
    })
  }

  const rootDirectory = resolveSavesRoot(event)

  return withGameLock(cleanHash, async () => {
    const existingDir = await findExistingGameDirectory(rootDirectory, cleanHash)
    const existingMeta = existingDir
      ? await getCloudSaveMetaFromDirectory(rootDirectory, existingDir.path, cleanHash, cleanSlot)
      : null

    if (options.expectedSha256 && existingMeta && existingMeta.sha256 !== options.expectedSha256) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflit de version : une sauvegarde plus recente existe sur le serveur',
        data: { serverMeta: existingMeta },
      })
    }

    const effectiveTitle =
      sanitizeOptionalLabel(options.gameTitle, 120) ??
      existingMeta?.gameTitle ??
      existingDir?.identity.gameTitle
    const effectiveSystem =
      sanitizeSystemId(options.systemId) ??
      sanitizeSystemId(existingMeta?.systemId) ??
      sanitizeSystemId(existingDir?.identity.systemId)

    const target = await resolveTargetGameDirectory(rootDirectory, cleanHash, {
      gameTitle: effectiveTitle,
      systemId: effectiveSystem,
    })
    const writeDirectory = existingDir ? existingDir.path : target.path
    const paths = buildSlotPaths(rootDirectory, writeDirectory, cleanHash, cleanSlot)
    const sha256 = computeSha256Hex(payload)
    const meta: CloudSaveSlotMeta = {
      gameHash: paths.gameHash,
      slot: paths.slot,
      size: payload.byteLength,
      sha256,
      updatedAt: new Date().toISOString(),
      encoding: options.encoding === 'gzip' ? 'gzip' : 'raw',
      gameTitle: effectiveTitle,
      systemId: effectiveSystem,
    }

    await mkdir(dirname(paths.dataPath), { recursive: true })

    const tempId = randomUUID()
    const tmpDataPath = resolve(paths.gameDirectory, `.${paths.slot}.${tempId}.bin.tmp`)
    const tmpMetaPath = resolve(paths.gameDirectory, `.${paths.slot}.${tempId}.meta.tmp`)

    try {
      await writeFile(tmpDataPath, payload)
      await writeFile(tmpMetaPath, JSON.stringify(meta, null, 2), 'utf8')
      await rename(tmpDataPath, paths.dataPath)
      await rename(tmpMetaPath, paths.metaPath)
    } catch (error) {
      await rm(tmpDataPath, { force: true }).catch(() => undefined)
      await rm(tmpMetaPath, { force: true }).catch(() => undefined)
      throw error
    }

    if (existingDir && target.path !== existingDir.path) {
      await rename(existingDir.path, target.path).catch(() => undefined)
    }

    return meta
  })
}

export const deleteCloudSave = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<boolean> => {
  const cleanHash = validateGameHash(gameHash)
  const cleanSlot = validateSaveSlot(slot)
  const rootDirectory = resolveSavesRoot(event)

  return withGameLock(cleanHash, async () => {
    const existingDir = await findExistingGameDirectory(rootDirectory, cleanHash)
    if (!existingDir) return false

    const paths = buildSlotPaths(rootDirectory, existingDir.path, cleanHash, cleanSlot)
    const existed = Boolean(await stat(paths.dataPath).catch(() => null))
    await rm(paths.dataPath, { force: true })
    await rm(paths.metaPath, { force: true })
    await rmdir(paths.gameDirectory).catch(() => undefined)
    return existed
  })
}

const listSavesInDirectory = async (
  rootDirectory: string,
  gameDirectory: string,
  cleanHash: string,
): Promise<CloudSaveSlotMeta[]> => {
  const entries = await readdir(gameDirectory).catch(() => [])
  const slots = entries
    .filter((entry) => entry.endsWith('.bin'))
    .map((entry) => entry.slice(0, -4))
    .filter((slot): slot is SaveSlotId => ALLOWED_SLOT_SET.has(slot))

  const results: CloudSaveSlotMeta[] = []
  for (const slot of slots) {
    const meta = await getCloudSaveMetaFromDirectory(rootDirectory, gameDirectory, cleanHash, slot)
    if (meta) {
      results.push(meta)
    }
  }

  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export const listGameCloudSaves = async (
  event: H3Event,
  gameHash: string,
): Promise<CloudSaveSlotMeta[]> => {
  const cleanHash = validateGameHash(gameHash)
  const rootDirectory = resolveSavesRoot(event)
  const existingDir = await findExistingGameDirectory(rootDirectory, cleanHash)
  if (!existingDir) return []

  return listSavesInDirectory(rootDirectory, existingDir.path, cleanHash)
}

export const listAllCloudSaves = async (event: H3Event): Promise<CloudSaveSlotMeta[]> => {
  const rootDirectory = resolveSavesRoot(event)
  const entries = await readdir(rootDirectory, { withFileTypes: true }).catch(() => [])

  const allSaves: CloudSaveSlotMeta[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    if (!SAFE_DIR_NAME_PATTERN.test(entry.name)) continue

    const isLegacyHashDir = GAME_HASH_PATTERN.test(entry.name)
    const isReadableDir = READABLE_DIR_HASH_SUFFIX.test(entry.name)
    if (!isLegacyHashDir && !isReadableDir) continue

    const candidatePath = assertWithinRoot(rootDirectory, resolve(rootDirectory, entry.name))
    const identity = await readDirectoryIdentity(candidatePath, entry.name)
    if (!identity) continue

    let effectiveDir = candidatePath
    if (isLegacyHashDir && (identity.gameTitle || identity.systemId)) {
      const migrated = await withGameLock(identity.gameHash, () =>
        syncGameSaveDirectoryUnlocked(rootDirectory, identity.gameHash, {
          gameTitle: identity.gameTitle,
          systemId: identity.systemId,
        }),
      )
      if (migrated) {
        effectiveDir = migrated
      }
    }

    const gameSaves = await listSavesInDirectory(rootDirectory, effectiveDir, identity.gameHash)
    allSaves.push(...gameSaves)
  }

  return allSaves.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
