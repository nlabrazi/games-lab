import { detectSystemFromFileName, formatGameTitle, SUPPORTED_EXTENSIONS } from '~/data/systems'
import type { LibraryGame, StorageUsageEstimate, SystemId } from '~/types/emulator'
import { extractZipEntry, inspectZipArchive } from './dos-zip'
import { computeRomFingerprint } from './game-hash'
import { resolveSaveKey } from './game-identity'

export const GAMES_LAB_DB_NAME = 'games-lab-v2'
export const GAMES_LAB_DB_VERSION = 2
export const LIBRARY_STORE = 'library'
export const ROM_BLOBS_STORE = 'rom-blobs'
export const SAVES_STORE = 'saves'
export const BIOS_STORE = 'bios'

const OPFS_ROMS_DIR = 'roms'

export const openGamesLabDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const idb = typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined
    if (!idb) {
      reject(new Error("IndexedDB n'est pas disponible dans ce navigateur."))
      return
    }

    const request = idb.open(GAMES_LAB_DB_NAME, GAMES_LAB_DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(LIBRARY_STORE)) {
        db.createObjectStore(LIBRARY_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(ROM_BLOBS_STORE)) {
        db.createObjectStore(ROM_BLOBS_STORE)
      }
      if (!db.objectStoreNames.contains(SAVES_STORE)) {
        const savesStore = db.createObjectStore(SAVES_STORE, { keyPath: 'key' })
        savesStore.createIndex('by-game', 'gameHash', { unique: false })
      }
      if (!db.objectStoreNames.contains(BIOS_STORE)) {
        const biosStore = db.createObjectStore(BIOS_STORE, { keyPath: 'id' })
        biosStore.createIndex('by-system', 'systemId', { unique: false })
      }
    }

    request.onerror = () =>
      reject(request.error ?? new Error("Impossible d'ouvrir la base locale."))
    request.onsuccess = () => resolve(request.result)
  })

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

const getOpfsRomsDirectory = async (): Promise<FileSystemDirectoryHandle | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    return null
  }
  try {
    const root = await navigator.storage.getDirectory()
    return await root.getDirectoryHandle(OPFS_ROMS_DIR, { create: true })
  } catch {
    return null
  }
}

const writeRomBinaryToOpfs = async (gameHash: string, bytes: Uint8Array): Promise<boolean> => {
  const dir = await getOpfsRomsDirectory()
  if (!dir) return false

  try {
    const fileHandle = await dir.getFileHandle(`${gameHash}.bin`, { create: true })
    if (typeof fileHandle.createWritable !== 'function') {
      return false
    }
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

const readRomBinaryFromOpfs = async (gameHash: string): Promise<Uint8Array | null> => {
  const dir = await getOpfsRomsDirectory()
  if (!dir) return null

  try {
    const fileHandle = await dir.getFileHandle(`${gameHash}.bin`, { create: false })
    const file = await fileHandle.getFile()
    return new Uint8Array(await file.arrayBuffer())
  } catch {
    return null
  }
}

const deleteRomBinaryFromOpfs = async (gameHash: string): Promise<void> => {
  const dir = await getOpfsRomsDirectory()
  if (!dir) return
  try {
    await dir.removeEntry(`${gameHash}.bin`)
  } catch {
    // Ignore missing entry
  }
}

const writeRomBinaryToIdb = async (gameHash: string, bytes: Uint8Array): Promise<void> => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  await withStore(ROM_BLOBS_STORE, 'readwrite', (store) => store.put(copy.buffer, gameHash))
}

const readRomBinaryFromIdb = async (gameHash: string): Promise<Uint8Array | null> => {
  const raw = await withStore<ArrayBuffer | Uint8Array | undefined>(
    ROM_BLOBS_STORE,
    'readonly',
    (store) => store.get(gameHash),
  )
  if (!raw) return null
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  return null
}

const deleteRomBinaryFromIdb = async (gameHash: string): Promise<void> => {
  await withStore(ROM_BLOBS_STORE, 'readwrite', (store) => store.delete(gameHash))
}

export const requestPersistentStorage = async (): Promise<boolean> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false
  }
  try {
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export const importRomFile = async (
  file: File,
  forcedSystemId?: SystemId,
): Promise<LibraryGame> => {
  if (file.size === 0) {
    throw new Error(`Le fichier « ${file.name} » est vide.`)
  }

  const lowerFileName = file.name.trim().toLowerCase()
  if (lowerFileName.endsWith('.cue')) {
    throw new Error(
      `Un fichier .cue seul ne contient que l'index des pistes : sélectionne « ${file.name} » avec son ou ses fichiers .bin ensemble (ou compresse-les dans un .zip, ou utilise un .chd).`,
    )
  }

  const isZipFile = lowerFileName.endsWith('.zip')
  const isJsDosFile = lowerFileName.endsWith('.jsdos')

  let targetFileName = file.name
  let titleSourceName = file.name
  let bytes = new Uint8Array(await file.arrayBuffer())
  let systemId: SystemId | null = forcedSystemId ?? detectSystemFromFileName(file.name)
  let dosExecutable: string | undefined
  let dosExecutables: string[] | undefined
  let dosMountCdrom: boolean | undefined

  if ((isZipFile || isJsDosFile) && forcedSystemId !== 'arcade') {
    try {
      const inspection = inspectZipArchive(bytes, file.name)
      if (
        isZipFile &&
        inspection.kind === 'console-rom' &&
        (!forcedSystemId || forcedSystemId !== 'dos')
      ) {
        bytes = extractZipEntry(bytes, inspection.entryPath)
        targetFileName = inspection.entryName
        titleSourceName = inspection.entryName
        systemId = forcedSystemId ?? inspection.systemId
      } else if (isZipFile && inspection.kind === 'cue-bundle' && forcedSystemId !== 'dos') {
        // Keep .cue + .bin tracks bundled inside the ZIP so they unpack together on launch
        systemId = forcedSystemId ?? inspection.systemId
        titleSourceName = inspection.cueFileName
      } else if (isZipFile && inspection.kind === 'amiga-zip' && forcedSystemId !== 'dos') {
        // Keep multi-disk (.adf/.dms/...) or WHDLoad (.slave) ZIPs intact so PUAE auto-mounts them
        systemId = forcedSystemId ?? 'amiga'
      } else if (inspection.kind === 'dos-zip') {
        systemId = forcedSystemId ?? 'dos'
        dosExecutable = inspection.suggestedExecutable
        dosExecutables = inspection.executables
        dosMountCdrom = inspection.looksLikeInstaller
      } else if (inspection.kind === 'jsdos-bundle') {
        systemId = forcedSystemId ?? 'dos'
        dosExecutables = inspection.executables.length > 0 ? inspection.executables : undefined
      } else if (isZipFile && forcedSystemId === 'dos') {
        throw new Error(
          `Aucun exécutable MS-DOS (.exe, .bat, .com) trouvé dans l'archive « ${file.name} ».`,
        )
      }
    } catch (error) {
      if (isZipFile) {
        throw error instanceof Error
          ? error
          : new Error(`Impossible de lire l'archive ZIP « ${file.name} ».`)
      }
    }
  }

  if (!systemId) {
    throw new Error(
      `Format non reconnu pour « ${file.name} ». Formats acceptés : ${SUPPORTED_EXTENSIONS.join(', ')}.`,
    )
  }

  void requestPersistentStorage()

  const blobForHash = new Blob([bytes])
  const gameHash = await computeRomFingerprint(blobForHash)
  const existing = await getLibraryGame(gameHash)

  const storedInOpfs = await writeRomBinaryToOpfs(gameHash, bytes)
  if (!storedInOpfs) {
    await writeRomBinaryToIdb(gameHash, bytes)
  }

  const now = new Date().toISOString()
  const record: LibraryGame = existing
    ? {
        ...existing,
        fileName: targetFileName,
        systemId,
        sizeBytes: bytes.byteLength,
        storageBackend: storedInOpfs ? 'opfs' : 'idb',
        romAvailable: true,
        updatedAt: now,
        dosExecutable: existing.dosExecutable ?? dosExecutable,
        dosExecutables: dosExecutables ?? existing.dosExecutables,
        dosMountCdrom: existing.dosMountCdrom ?? dosMountCdrom,
      }
    : {
        id: gameHash,
        gameHash,
        title: formatGameTitle(titleSourceName),
        description: '',
        descriptionChecked: false,
        metadataValidated: false,
        fileName: targetFileName,
        systemId,
        sizeBytes: bytes.byteLength,
        addedAt: now,
        lastPlayedAt: null,
        updatedAt: now,
        favorite: false,
        storageBackend: storedInOpfs ? 'opfs' : 'idb',
        romAvailable: true,
        playTimeSeconds: 0,
        dosExecutable,
        dosExecutables,
        dosMountCdrom,
      }

  await withStore(LIBRARY_STORE, 'readwrite', (store) => store.put(record))
  return record
}

export const listLibraryGames = async (): Promise<LibraryGame[]> => {
  const items = await withStore<LibraryGame[]>(LIBRARY_STORE, 'readonly', (store) => store.getAll())
  return items
    .map((item) => ({
      ...item,
      romAvailable: true,
    }))
    .sort((a, b) => {
      const aTime = a.lastPlayedAt ?? a.addedAt
      const bTime = b.lastPlayedAt ?? b.addedAt
      return bTime.localeCompare(aTime)
    })
}

export const getLibraryGame = async (gameHash: string): Promise<LibraryGame | null> => {
  const item = await withStore<LibraryGame | undefined>(LIBRARY_STORE, 'readonly', (store) =>
    store.get(gameHash),
  )
  return item ?? null
}

export const readRomBinary = async (gameHash: string): Promise<Uint8Array | null> => {
  const fromOpfs = await readRomBinaryFromOpfs(gameHash)
  if (fromOpfs) return fromOpfs
  return readRomBinaryFromIdb(gameHash)
}

export const updateLibraryGame = async (
  gameHash: string,
  patch: Partial<
    Pick<
      LibraryGame,
      | 'saveKey'
      | 'title'
      | 'description'
      | 'descriptionChecked'
      | 'metadataValidated'
      | 'coverUrl'
      | 'fallbackCoverUrl'
      | 'releaseYear'
      | 'genres'
      | 'favorite'
      | 'lastPlayedAt'
      | 'playTimeSeconds'
      | 'systemId'
      | 'dosExecutable'
      | 'dosExecutables'
      | 'dosAutoexec'
      | 'dosMountCdrom'
      | 'dosCycles'
      | 'dosMouseMode'
      | 'dosShortcuts'
    >
  >,
  options: { preserveUpdatedAt?: boolean } = {},
): Promise<LibraryGame | null> => {
  const db = await openGamesLabDb()
  try {
    return await new Promise<LibraryGame | null>((resolve, reject) => {
      const tx = db.transaction(LIBRARY_STORE, 'readwrite')
      const store = tx.objectStore(LIBRARY_STORE)
      const getReq = store.get(gameHash)
      let result: LibraryGame | null = null

      getReq.onerror = () => reject(getReq.error)
      getReq.onsuccess = () => {
        const existing = getReq.result as LibraryGame | undefined
        if (!existing) {
          result = null
          return
        }

        const updated: LibraryGame = {
          ...existing,
          ...patch,
          updatedAt: options.preserveUpdatedAt
            ? (existing.updatedAt ?? new Date().toISOString())
            : new Date().toISOString(),
          saveKey:
            patch.saveKey !== undefined
              ? patch.saveKey.trim() && patch.saveKey.trim() !== existing.gameHash
                ? patch.saveKey.trim()
                : undefined
              : existing.saveKey,
          title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
          description:
            patch.description !== undefined ? patch.description.trim() : existing.description,
          coverUrl:
            patch.coverUrl !== undefined ? patch.coverUrl.trim() || undefined : existing.coverUrl,
          fallbackCoverUrl:
            patch.fallbackCoverUrl !== undefined
              ? patch.fallbackCoverUrl.trim() || undefined
              : existing.fallbackCoverUrl,
        }
        // Strip Vue reactive Proxies from nested arrays/objects before IndexedDB structuredClone
        if (updated.genres) {
          updated.genres = [...updated.genres]
        }
        if (updated.dosExecutables) {
          updated.dosExecutables = [...updated.dosExecutables]
        }
        if (updated.dosShortcuts) {
          updated.dosShortcuts = updated.dosShortcuts.map((shortcut) => ({ ...shortcut }))
        }
        result = updated
        const putReq = store.put(updated)
        putReq.onerror = () => reject(putReq.error)
      }

      tx.oncomplete = () => resolve(result)
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export const deleteLibraryGame = async (
  gameHash: string,
  alsoDeleteLocalSaves = false,
): Promise<void> => {
  const existing = await getLibraryGame(gameHash).catch(() => null)
  const targetSaveKey = existing ? resolveSaveKey(existing) : gameHash

  await Promise.all([
    deleteRomBinaryFromOpfs(gameHash),
    deleteRomBinaryFromIdb(gameHash),
    withStore(LIBRARY_STORE, 'readwrite', (store) => store.delete(gameHash)),
  ])

  if (alsoDeleteLocalSaves) {
    const remaining = await listLibraryGames().catch(() => [])
    const stillShared = remaining.some((item) => resolveSaveKey(item) === targetSaveKey)
    if (stillShared) return

    const db = await openGamesLabDb()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SAVES_STORE, 'readwrite')
        const index = tx.objectStore(SAVES_STORE).index('by-game')
        const cursorReq = index.openCursor(IDBKeyRange.only(targetSaveKey))
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result
          if (cursor) {
            cursor.delete()
            cursor.continue()
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    } finally {
      db.close()
    }
  }
}

export const getStorageUsageEstimate = async (): Promise<StorageUsageEstimate> => {
  const games = await listLibraryGames().catch(() => [])
  const libraryBytes = games.reduce((sum, game) => sum + game.sizeBytes, 0)

  let usageBytes = libraryBytes
  let quotaBytes = 0
  let persisted = false

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate()
        usageBytes = est.usage ?? libraryBytes
        quotaBytes = est.quota ?? 0
      }
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted()
      }
    } catch {
      // Ignore estimate errors in restricted contexts
    }
  }

  return {
    usageBytes,
    quotaBytes,
    libraryBytes,
    persisted,
  }
}
