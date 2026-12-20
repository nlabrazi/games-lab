import type { LocalBiosRecord, SystemId } from '~/types/emulator'
import { normalizeLocalBiosPayload } from '../../shared/utils/bios-normalizer'
import {
  BIOS_STORE,
  openGamesLabDb,
  ROM_BLOBS_STORE,
  requestPersistentStorage,
} from './rom-storage'

const OPFS_BIOS_DIR = 'bios'
const MAX_BIOS_BYTES = 20 * 1024 * 1024 // 20 MB

const sanitizeBiosFileName = (raw: string): string => {
  const base = raw.split(/[/\\]/).pop()?.trim() ?? ''
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_')
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error('Nom de fichier BIOS invalide.')
  }
  return cleaned
}

const makeBiosId = (systemId: SystemId, fileName: string): string => `${systemId}:${fileName}`
const makeBlobKey = (systemId: SystemId, fileName: string): string => `bios:${systemId}:${fileName}`

const withStore = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const db = await openGamesLabDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      const request = operation(tx.objectStore(storeName))
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

const getOpfsBiosSystemDir = async (
  systemId: SystemId,
  create = true,
): Promise<FileSystemDirectoryHandle | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return null
  }
  try {
    const root = await navigator.storage.getDirectory()
    const biosRoot = await root.getDirectoryHandle(OPFS_BIOS_DIR, { create })
    return await biosRoot.getDirectoryHandle(systemId, { create })
  } catch {
    return null
  }
}

const writeBiosToOpfs = async (
  systemId: SystemId,
  fileName: string,
  bytes: Uint8Array,
): Promise<boolean> => {
  const dir = await getOpfsBiosSystemDir(systemId, true)
  if (!dir) return false
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: true })
    if (typeof fileHandle.createWritable !== 'function') return false
    const writable = await fileHandle.createWritable()
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    await writable.write(copy)
    await writable.close()
    return true
  } catch {
    return false
  }
}

const readBiosFromOpfs = async (
  systemId: SystemId,
  fileName: string,
): Promise<Uint8Array | null> => {
  const dir = await getOpfsBiosSystemDir(systemId, false)
  if (!dir) return null
  try {
    const fileHandle = await dir.getFileHandle(fileName, { create: false })
    const file = await fileHandle.getFile()
    return new Uint8Array(await file.arrayBuffer())
  } catch {
    return null
  }
}

const deleteBiosFromOpfs = async (systemId: SystemId, fileName: string): Promise<void> => {
  const dir = await getOpfsBiosSystemDir(systemId, false)
  if (!dir) return
  try {
    await dir.removeEntry(fileName)
  } catch {
    // Ignore missing entry
  }
}

const writeBiosToIdb = async (
  systemId: SystemId,
  fileName: string,
  bytes: Uint8Array,
): Promise<void> => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  await withStore(ROM_BLOBS_STORE, 'readwrite', (store) =>
    store.put(copy.buffer, makeBlobKey(systemId, fileName)),
  )
}

const readBiosFromIdb = async (
  systemId: SystemId,
  fileName: string,
): Promise<Uint8Array | null> => {
  const raw = await withStore<ArrayBuffer | Uint8Array | undefined>(
    ROM_BLOBS_STORE,
    'readonly',
    (store) => store.get(makeBlobKey(systemId, fileName)),
  )
  if (!raw) return null
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  return null
}

const deleteBiosFromIdb = async (systemId: SystemId, fileName: string): Promise<void> => {
  await withStore(ROM_BLOBS_STORE, 'readwrite', (store) =>
    store.delete(makeBlobKey(systemId, fileName)),
  )
}

export const importBiosFile = async (systemId: SystemId, file: File): Promise<LocalBiosRecord> => {
  if (file.size === 0) {
    throw new Error(`Le fichier BIOS « ${file.name} » est vide.`)
  }
  if (file.size > MAX_BIOS_BYTES) {
    throw new Error(`Le fichier BIOS « ${file.name} » dépasse 20 Mo.`)
  }

  const rawFileName = sanitizeBiosFileName(file.name)
  const rawBytes = new Uint8Array(await file.arrayBuffer())
  const normalized = normalizeLocalBiosPayload(systemId, rawFileName, rawBytes)
  const fileName = normalized.fileName
  const bytes = normalized.bytes

  void requestPersistentStorage()

  const storedInOpfs = await writeBiosToOpfs(systemId, fileName, bytes)
  if (!storedInOpfs) {
    await writeBiosToIdb(systemId, fileName, bytes)
  }

  const record: LocalBiosRecord = {
    id: makeBiosId(systemId, fileName),
    systemId,
    fileName,
    sizeBytes: bytes.byteLength,
    addedAt: new Date().toISOString(),
    storageBackend: storedInOpfs ? 'opfs' : 'idb',
  }

  await withStore(BIOS_STORE, 'readwrite', (store) => store.put(record))
  return record
}

export const listBiosForSystem = async (systemId: SystemId): Promise<LocalBiosRecord[]> => {
  const items = await withStore<LocalBiosRecord[]>(BIOS_STORE, 'readonly', (store) =>
    store.index('by-system').getAll(IDBKeyRange.only(systemId)),
  )
  return items.sort((a, b) => a.fileName.localeCompare(b.fileName))
}

export const readBiosBinariesForSystem = async (
  systemId: SystemId,
): Promise<Array<{ fileName: string; data: Uint8Array }>> => {
  const records = await listBiosForSystem(systemId)
  const byFileName = new Map<string, Uint8Array>()

  for (const record of records) {
    const fromOpfs = await readBiosFromOpfs(systemId, record.fileName)
    const rawData = fromOpfs ?? (await readBiosFromIdb(systemId, record.fileName))
    if (rawData && rawData.byteLength > 0) {
      const normalized = normalizeLocalBiosPayload(systemId, record.fileName, rawData)
      byFileName.set(normalized.fileName, normalized.bytes)
    }
  }

  return Array.from(byFileName.entries()).map(([fileName, data]) => ({ fileName, data }))
}

export const deleteBiosFile = async (systemId: SystemId, fileName: string): Promise<void> => {
  const cleanName = sanitizeBiosFileName(fileName)
  await Promise.all([
    deleteBiosFromOpfs(systemId, cleanName),
    deleteBiosFromIdb(systemId, cleanName),
    withStore(BIOS_STORE, 'readwrite', (store) => store.delete(makeBiosId(systemId, cleanName))),
  ])
}

export interface ServerBiosSummary {
  fileName: string
  label: string
  sizeBytes: number
  md5: string
  transformed: 'none' | 'dedoubled-256k' | 'stripped-512b-header'
}

const serverBiosBinaryCache = new Map<string, Uint8Array>()

export const clearServerBiosMemoryCache = () => {
  serverBiosBinaryCache.clear()
}

export const listServerBiosForSystem = async (
  systemId: SystemId,
  fetchImpl: typeof fetch = fetch,
): Promise<ServerBiosSummary[]> => {
  if (import.meta.server) return []
  try {
    const response = await fetchImpl(`/api/bios/${encodeURIComponent(systemId)}`, {
      cache: 'no-store',
    })
    if (!response.ok) return []
    const payload = (await response.json()) as { files?: ServerBiosSummary[] }
    return Array.isArray(payload.files) ? payload.files : []
  } catch {
    return []
  }
}

export const fetchServerBiosBinariesForSystem = async (
  systemId: SystemId,
  options: {
    skipFileNames?: ReadonlySet<string>
    fetchImpl?: typeof fetch
  } = {},
): Promise<Array<{ fileName: string; data: Uint8Array }>> => {
  const fetchImpl = options.fetchImpl ?? fetch
  const entries = await listServerBiosForSystem(systemId, fetchImpl)
  if (entries.length === 0) return []

  const loaded: Array<{ fileName: string; data: Uint8Array }> = []
  for (const entry of entries) {
    if (options.skipFileNames?.has(entry.fileName)) continue

    const cacheKey = `${systemId}:${entry.fileName}:${entry.md5}`
    const cached = serverBiosBinaryCache.get(cacheKey)
    if (cached) {
      loaded.push({ fileName: entry.fileName, data: cached })
      continue
    }

    try {
      const response = await fetchImpl(
        `/api/bios/${encodeURIComponent(systemId)}/${encodeURIComponent(entry.fileName)}`,
        { cache: 'no-store' },
      )
      if (!response.ok) continue
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.byteLength === 0) continue
      serverBiosBinaryCache.set(cacheKey, bytes)
      loaded.push({ fileName: entry.fileName, data: bytes })
    } catch {
      // Skip individual download failure and continue with remaining BIOS files
    }
  }

  return loaded
}

export const loadMergedBiosBinariesForSystem = async (
  systemId: SystemId,
  options: {
    includeServerBios: boolean
    fetchImpl?: typeof fetch
  },
): Promise<{
  files: Array<{ fileName: string; data: Uint8Array }>
  localCount: number
  serverCount: number
}> => {
  const localFiles = await readBiosBinariesForSystem(systemId).catch(() => [])
  const merged = new Map<string, Uint8Array>()
  for (const item of localFiles) {
    merged.set(item.fileName, item.data)
  }

  let serverCount = 0
  if (options.includeServerBios) {
    const serverFiles = await fetchServerBiosBinariesForSystem(systemId, {
      skipFileNames: new Set(merged.keys()),
      fetchImpl: options.fetchImpl,
    }).catch(() => [])
    for (const item of serverFiles) {
      if (!merged.has(item.fileName)) {
        merged.set(item.fileName, item.data)
        serverCount++
      }
    }
  }

  return {
    files: Array.from(merged.entries()).map(([fileName, data]) => ({ fileName, data })),
    localCount: localFiles.length,
    serverCount,
  }
}
