import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import process from 'node:process'
import { createError, type H3Event } from 'h3'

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

export const resolveSavesRoot = (event: H3Event): string => {
  const config = useRuntimeConfig(event)
  return resolve(
    process.env.NUXT_SAVES_DIR ??
      process.env.DOS_SAVES_DIR ??
      (typeof config.savesDir === 'string' ? config.savesDir : 'local/saves'),
  )
}

export const resolveSavePaths = (event: H3Event, gameHash: string, slot: SaveSlotId) => {
  const rootDirectory = resolveSavesRoot(event)
  const cleanHash = validateGameHash(gameHash)
  const cleanSlot = validateSaveSlot(slot)
  const gameDirectory = resolve(rootDirectory, cleanHash)
  const dataPath = resolve(gameDirectory, `${cleanSlot}.bin`)
  const metaPath = resolve(gameDirectory, `${cleanSlot}.meta.json`)

  if (
    !dataPath.startsWith(`${rootDirectory}${sep}`) ||
    !metaPath.startsWith(`${rootDirectory}${sep}`)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Chemin de sauvegarde invalide',
    })
  }

  return {
    rootDirectory,
    gameDirectory,
    dataPath,
    metaPath,
    gameHash: cleanHash,
    slot: cleanSlot,
  }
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

const computeSha256Hex = (payload: Uint8Array): string =>
  createHash('sha256').update(payload).digest('hex')

export const getCloudSaveMeta = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<CloudSaveSlotMeta | null> => {
  const paths = resolveSavePaths(event, gameHash, slot)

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

export const readCloudSave = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<{ data: Buffer; meta: CloudSaveSlotMeta } | null> => {
  const paths = resolveSavePaths(event, gameHash, slot)
  const meta = await getCloudSaveMeta(event, gameHash, slot)
  if (!meta) {
    return null
  }

  const data = await readFile(paths.dataPath).catch(() => null)
  if (!data) {
    return null
  }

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

  const cleanSlot = validateSaveSlot(slot)
  const maxBytes = SLOT_MAX_BYTES[cleanSlot]
  if (payload.byteLength > maxBytes) {
    throw createError({
      statusCode: 413,
      statusMessage: 'Fichier de sauvegarde trop volumineux pour ce slot',
    })
  }

  const paths = resolveSavePaths(event, gameHash, cleanSlot)

  if (options.expectedSha256) {
    const existing = await getCloudSaveMeta(event, paths.gameHash, paths.slot)
    if (existing && existing.sha256 !== options.expectedSha256) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Conflit de version : une sauvegarde plus recente existe sur le serveur',
        data: { serverMeta: existing },
      })
    }
  }

  const sha256 = computeSha256Hex(payload)
  const meta: CloudSaveSlotMeta = {
    gameHash: paths.gameHash,
    slot: paths.slot,
    size: payload.byteLength,
    sha256,
    updatedAt: new Date().toISOString(),
    encoding: options.encoding === 'gzip' ? 'gzip' : 'raw',
    gameTitle: sanitizeOptionalLabel(options.gameTitle, 120),
    systemId: sanitizeOptionalLabel(options.systemId, 32),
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

  return meta
}

export const deleteCloudSave = async (
  event: H3Event,
  gameHash: string,
  slot: SaveSlotId,
): Promise<boolean> => {
  const paths = resolveSavePaths(event, gameHash, slot)
  const existed = Boolean(await stat(paths.dataPath).catch(() => null))
  await rm(paths.dataPath, { force: true })
  await rm(paths.metaPath, { force: true })
  return existed
}

export const listGameCloudSaves = async (
  event: H3Event,
  gameHash: string,
): Promise<CloudSaveSlotMeta[]> => {
  const cleanHash = validateGameHash(gameHash)
  const rootDirectory = resolveSavesRoot(event)
  const gameDirectory = resolve(rootDirectory, cleanHash)

  const entries = await readdir(gameDirectory).catch(() => [])
  const slots = entries
    .filter((entry) => entry.endsWith('.bin'))
    .map((entry) => entry.slice(0, -4))
    .filter((slot): slot is SaveSlotId => ALLOWED_SLOT_SET.has(slot))

  const results: CloudSaveSlotMeta[] = []
  for (const slot of slots) {
    const meta = await getCloudSaveMeta(event, cleanHash, slot)
    if (meta) {
      results.push(meta)
    }
  }

  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export const listAllCloudSaves = async (event: H3Event): Promise<CloudSaveSlotMeta[]> => {
  const rootDirectory = resolveSavesRoot(event)
  const entries = await readdir(rootDirectory, { withFileTypes: true }).catch(() => [])

  const allSaves: CloudSaveSlotMeta[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !GAME_HASH_PATTERN.test(entry.name)) {
      continue
    }
    const gameSaves = await listGameCloudSaves(event, entry.name)
    allSaves.push(...gameSaves)
  }

  return allSaves.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
