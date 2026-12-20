import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import process from 'node:process'
import { createError, type H3Event } from 'h3'
import {
  type IdentifiedBios,
  identifyKnownBios,
  isCandidateBiosFile,
  KNOWN_BIOS_SIGNATURES,
  type KnownBiosSignature,
} from '../../shared/utils/bios-normalizer'
import { isSupportedSystemId, type SystemId } from '../../shared/utils/systems'

const CATALOG_CACHE_TTL_MS = 60_000
const MAX_SCAN_DEPTH = 4
const MAX_SCANNED_FILES = 5_000
const SAFE_FILE_NAME_PATTERN = /^[a-zA-Z0-9._-]+$/

export interface ServerBiosMeta {
  fileName: string
  label: string
  sizeBytes: number
  md5: string
  transformed: IdentifiedBios['transformed']
}

interface IndexedServerBios extends ServerBiosMeta {
  systemId: SystemId
  sourcePath: string
}

interface CatalogCacheEntry {
  expiresAt: number
  bySystem: Map<SystemId, Map<string, IndexedServerBios>>
}

const catalogCache = new Map<string, CatalogCacheEntry>()

export const clearBiosCatalogCache = () => {
  catalogCache.clear()
}

export const validateBiosSystemId = (value: string | undefined): SystemId => {
  if (!isSupportedSystemId(value)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Systeme de console invalide',
    })
  }
  return value
}

export const validateBiosFileName = (value: string | undefined): string => {
  if (
    !value ||
    value.includes('\0') ||
    value.includes('/') ||
    value.includes('\\') ||
    value === '.' ||
    value === '..' ||
    value.includes('..') ||
    !SAFE_FILE_NAME_PATTERN.test(value)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nom de fichier BIOS invalide',
    })
  }
  return value
}

export const resolveBiosRoot = (event: H3Event): string => {
  const config = useRuntimeConfig(event)
  return resolve(
    process.env.NUXT_BIOS_DIR ??
      (typeof config.biosDir === 'string' && config.biosDir.trim() ? config.biosDir : 'local/bios'),
  )
}

const isInsideRoot = (candidatePath: string, rootPath: string): boolean =>
  candidatePath.startsWith(`${rootPath}${sep}`)

const transformPayload = (
  rawBytes: Uint8Array,
  transformed: IdentifiedBios['transformed'],
): Uint8Array => {
  if (transformed === 'dedoubled-256k' && rawBytes.byteLength === 524_288) {
    return rawBytes.subarray(0, 262_144)
  }
  if (transformed === 'stripped-512b-header' && rawBytes.byteLength === 262_656) {
    return rawBytes.subarray(512)
  }
  return rawBytes
}

export const scanBiosDirectory = async (
  rootDirectory: string,
  signatures: readonly KnownBiosSignature[] = KNOWN_BIOS_SIGNATURES,
): Promise<Map<SystemId, Map<string, IndexedServerBios>>> => {
  const bySystem = new Map<SystemId, Map<string, IndexedServerBios>>()
  const realRoot = await realpath(rootDirectory).catch(() => null)
  if (!realRoot) {
    return bySystem
  }

  let visitedFiles = 0

  const walk = async (dirPath: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH || visitedFiles >= MAX_SCANNED_FILES) return
    const entries = await readdir(dirPath, { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name))

    for (const entry of entries) {
      if (visitedFiles >= MAX_SCANNED_FILES) break
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue

      const entryPath = resolve(dirPath, entry.name)
      if (!isInsideRoot(entryPath, realRoot)) continue

      if (entry.isDirectory()) {
        await walk(entryPath, depth + 1)
        continue
      }

      if (!entry.isFile()) continue
      visitedFiles++

      const fileStat = await stat(entryPath).catch(() => null)
      if (!fileStat?.isFile()) continue
      if (signatures === KNOWN_BIOS_SIGNATURES && !isCandidateBiosFile(entry.name, fileStat.size)) {
        continue
      }

      const rawBytes = await readFile(entryPath).catch(() => null)
      if (!rawBytes) continue

      const identified = identifyKnownBios(entry.name, rawBytes, undefined, signatures)
      if (!identified) continue

      let systemMap = bySystem.get(identified.systemId)
      if (!systemMap) {
        systemMap = new Map()
        bySystem.set(identified.systemId, systemMap)
      }

      const existing = systemMap.get(identified.canonicalFileName)
      // Prefer untransformed dumps over de-doubled/stripped ones if both exist.
      if (!existing || (existing.transformed !== 'none' && identified.transformed === 'none')) {
        systemMap.set(identified.canonicalFileName, {
          systemId: identified.systemId,
          fileName: identified.canonicalFileName,
          label: identified.label,
          sizeBytes: identified.bytes.byteLength,
          md5: identified.md5,
          transformed: identified.transformed,
          sourcePath: entryPath,
        })
      }
    }
  }

  await walk(realRoot, 0)
  return bySystem
}

const getIndexedCatalog = async (
  event: H3Event,
  signatures: readonly KnownBiosSignature[] = KNOWN_BIOS_SIGNATURES,
): Promise<Map<SystemId, Map<string, IndexedServerBios>>> => {
  const rootDirectory = resolveBiosRoot(event)
  if (signatures !== KNOWN_BIOS_SIGNATURES) {
    return await scanBiosDirectory(rootDirectory, signatures)
  }

  const now = Date.now()
  const cached = catalogCache.get(rootDirectory)
  if (cached && cached.expiresAt > now) {
    return cached.bySystem
  }

  const bySystem = await scanBiosDirectory(rootDirectory)
  catalogCache.set(rootDirectory, {
    expiresAt: now + CATALOG_CACHE_TTL_MS,
    bySystem,
  })
  return bySystem
}

export const listServerBiosForSystem = async (
  event: H3Event,
  systemId: SystemId,
  signatures: readonly KnownBiosSignature[] = KNOWN_BIOS_SIGNATURES,
): Promise<ServerBiosMeta[]> => {
  const catalog = await getIndexedCatalog(event, signatures)
  const systemMap = catalog.get(systemId)
  if (!systemMap) return []

  return Array.from(systemMap.values())
    .map(({ fileName, label, sizeBytes, md5, transformed }) => ({
      fileName,
      label,
      sizeBytes,
      md5,
      transformed,
    }))
    .sort((a, b) => a.fileName.localeCompare(b.fileName))
}

export const readServerBiosBinary = async (
  event: H3Event,
  systemId: SystemId,
  fileName: string,
  signatures: readonly KnownBiosSignature[] = KNOWN_BIOS_SIGNATURES,
): Promise<{ data: Uint8Array; meta: ServerBiosMeta } | null> => {
  const cleanFileName = validateBiosFileName(fileName)
  const catalog = await getIndexedCatalog(event, signatures)
  const entry = catalog.get(systemId)?.get(cleanFileName)
  if (!entry) return null

  const rootDirectory = resolveBiosRoot(event)
  const realRoot = await realpath(rootDirectory).catch(() => null)
  if (!realRoot || !isInsideRoot(entry.sourcePath, realRoot)) {
    return null
  }

  const rawBytes = await readFile(entry.sourcePath).catch(() => null)
  if (!rawBytes) return null

  const normalizedBytes = transformPayload(rawBytes, entry.transformed)
  return {
    data: normalizedBytes,
    meta: {
      fileName: entry.fileName,
      label: entry.label,
      sizeBytes: normalizedBytes.byteLength,
      md5: entry.md5,
      transformed: entry.transformed,
    },
  }
}
