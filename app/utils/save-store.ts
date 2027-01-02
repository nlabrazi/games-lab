import type {
  CloudSaveMeta,
  LocalSaveRecord,
  SaveEncoding,
  SaveSlotId,
  SlotSyncSummary,
  SystemId,
} from '~/types/emulator'
import { hasMeaningfulDosSaveChanges } from './dos-zip'
import { compressPayload, computeSha256Hex, decompressPayload } from './game-hash'
import { openGamesLabDb, SAVES_STORE } from './rom-storage'

export const CONSOLE_STATE_SLOTS: readonly SaveSlotId[] = ['autosave', 'slot-1', 'slot-2', 'slot-3']

export const makeSaveKey = (gameHash: string, slot: SaveSlotId): string => `${gameHash}:${slot}`

const normalizeStoredRecord = (raw: unknown): LocalSaveRecord | null => {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Partial<LocalSaveRecord> & { data?: Uint8Array | ArrayBuffer }
  if (!record.key || !record.gameHash || !record.slot || !record.data) return null

  const bytes =
    record.data instanceof Uint8Array
      ? record.data
      : record.data instanceof ArrayBuffer
        ? new Uint8Array(record.data)
        : null
  if (!bytes) return null

  return {
    key: record.key,
    gameHash: record.gameHash,
    slot: record.slot,
    data: bytes,
    sha256: record.sha256 ?? '',
    updatedAt: record.updatedAt ?? new Date(0).toISOString(),
    sizeBytes: record.sizeBytes ?? bytes.byteLength,
    thumbnailDataUrl: record.thumbnailDataUrl,
    syncedSha256: record.syncedSha256,
    syncedAt: record.syncedAt,
  }
}

export interface SaveLocalSlotParams {
  gameHash: string
  slot: SaveSlotId
  data: Uint8Array
  thumbnailDataUrl?: string
  syncedSha256?: string
  syncedAt?: string
  updatedAt?: string
}

export const saveLocalSlot = async (params: SaveLocalSlotParams): Promise<LocalSaveRecord> => {
  const bytes = new Uint8Array(params.data.byteLength)
  bytes.set(params.data)
  const sha256 = await computeSha256Hex(bytes)
  const key = makeSaveKey(params.gameHash, params.slot)

  const existing = await loadLocalSlot(params.gameHash, params.slot)
  const record: LocalSaveRecord = {
    key,
    gameHash: params.gameHash,
    slot: params.slot,
    data: bytes,
    sha256,
    updatedAt: params.updatedAt ?? new Date().toISOString(),
    sizeBytes: bytes.byteLength,
    thumbnailDataUrl: params.thumbnailDataUrl ?? existing?.thumbnailDataUrl,
    syncedSha256: params.syncedSha256 ?? existing?.syncedSha256,
    syncedAt: params.syncedAt ?? existing?.syncedAt,
  }

  const db = await openGamesLabDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVES_STORE, 'readwrite')
      tx.objectStore(SAVES_STORE).put({
        ...record,
        data: bytes.buffer,
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }

  return record
}

export const loadLocalSlot = async (
  gameHash: string,
  slot: SaveSlotId,
): Promise<LocalSaveRecord | null> => {
  const db = await openGamesLabDb()
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(SAVES_STORE, 'readonly')
      const req = tx.objectStore(SAVES_STORE).get(makeSaveKey(gameHash, slot))
      req.onerror = () => reject(req.error)
      req.onsuccess = () => resolve(req.result)
    })
    return normalizeStoredRecord(raw)
  } finally {
    db.close()
  }
}

export const listLocalSavesForGame = async (gameHash: string): Promise<LocalSaveRecord[]> => {
  const db = await openGamesLabDb()
  try {
    const rawList = await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction(SAVES_STORE, 'readonly')
      const index = tx.objectStore(SAVES_STORE).index('by-game')
      const req = index.getAll(IDBKeyRange.only(gameHash))
      req.onerror = () => reject(req.error)
      req.onsuccess = () => resolve(req.result ?? [])
    })

    return rawList
      .map(normalizeStoredRecord)
      .filter((item): item is LocalSaveRecord => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  } finally {
    db.close()
  }
}

export const deleteLocalSlot = async (gameHash: string, slot: SaveSlotId): Promise<void> => {
  const db = await openGamesLabDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVES_STORE, 'readwrite')
      tx.objectStore(SAVES_STORE).delete(makeSaveKey(gameHash, slot))
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

export const exportSaveToDownload = (record: LocalSaveRecord, gameTitle: string): void => {
  if (typeof window === 'undefined') return
  const safeBase = gameTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const ext = record.slot === 'sram' ? 'sav' : record.slot === 'dos' ? 'jdsave' : 'state'
  const copy = new Uint8Array(record.data.byteLength)
  copy.set(record.data)
  const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeBase || 'save'}-${record.slot}.${ext}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export class CloudSaveConflictError extends Error {
  readonly serverMeta?: CloudSaveMeta

  constructor(message: string, serverMeta?: CloudSaveMeta) {
    super(message)
    this.name = 'CloudSaveConflictError'
    this.serverMeta = serverMeta
  }
}

export const listCloudSavesForGame = async (gameHash: string): Promise<CloudSaveMeta[]> => {
  const response = await fetch(`/api/saves?gameHash=${encodeURIComponent(gameHash)}`, {
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`Impossible de lister les sauvegardes cloud (${response.status}).`)
  }
  const body = (await response.json()) as { saves?: CloudSaveMeta[] }
  return body.saves ?? []
}

export const pushSlotToCloud = async (
  record: LocalSaveRecord,
  options: { gameTitle?: string; systemId?: SystemId; force?: boolean } = {},
): Promise<CloudSaveMeta> => {
  const { payload, encoding } = await compressPayload(record.data)
  const bodyCopy = new Uint8Array(payload.byteLength)
  bodyCopy.set(payload)

  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'x-save-encoding': encoding,
  }
  if (options.gameTitle) {
    headers['x-game-title'] = encodeURIComponent(options.gameTitle)
  }
  if (options.systemId) {
    headers['x-system-id'] = options.systemId
  }
  if (!options.force && record.syncedSha256) {
    headers['x-expected-sha256'] = record.syncedSha256
  }

  const response = await fetch(
    `/api/saves/${encodeURIComponent(record.gameHash)}/${encodeURIComponent(record.slot)}`,
    {
      method: 'PUT',
      headers,
      body: bodyCopy,
    },
  )

  if (response.status === 409) {
    const conflictBody = (await response.json().catch(() => null)) as {
      data?: { serverMeta?: CloudSaveMeta }
    } | null
    throw new CloudSaveConflictError(
      'Une sauvegarde cloud plus récente existe sur un autre appareil.',
      conflictBody?.data?.serverMeta,
    )
  }

  if (!response.ok) {
    throw new Error(`Échec de l'envoi vers le cloud (${response.status}).`)
  }

  const body = (await response.json()) as { save: CloudSaveMeta }
  await saveLocalSlot({
    gameHash: record.gameHash,
    slot: record.slot,
    data: record.data,
    thumbnailDataUrl: record.thumbnailDataUrl,
    syncedSha256: body.save.sha256,
    syncedAt: body.save.updatedAt,
    updatedAt: record.updatedAt,
  })

  return body.save
}

export const pullSlotFromCloud = async (
  gameHash: string,
  slot: SaveSlotId,
): Promise<LocalSaveRecord> => {
  const response = await fetch(
    `/api/saves/${encodeURIComponent(gameHash)}/${encodeURIComponent(slot)}`,
    { cache: 'no-store' },
  )

  if (!response.ok) {
    throw new Error(`Impossible de télécharger la sauvegarde cloud (${response.status}).`)
  }

  const encodingHeader = response.headers.get('x-save-encoding')
  const encoding: SaveEncoding = encodingHeader === 'gzip' ? 'gzip' : 'raw'
  const serverSha = response.headers.get('x-save-sha256') ?? undefined
  const serverUpdatedAt = response.headers.get('x-save-updated-at') ?? new Date().toISOString()

  const rawBytes = new Uint8Array(await response.arrayBuffer())
  const decoded = await decompressPayload(rawBytes, encoding)

  return saveLocalSlot({
    gameHash,
    slot,
    data: decoded,
    syncedSha256: serverSha,
    syncedAt: serverUpdatedAt,
    updatedAt: serverUpdatedAt,
  })
}

export const deleteCloudSaveSlot = async (gameHash: string, slot: SaveSlotId): Promise<void> => {
  const response = await fetch(
    `/api/saves/${encodeURIComponent(gameHash)}/${encodeURIComponent(slot)}`,
    { method: 'DELETE' },
  )
  if (!response.ok) {
    throw new Error(`Impossible de supprimer la sauvegarde cloud (${response.status}).`)
  }
}

export const reconcileGameSaves = (
  localSaves: LocalSaveRecord[],
  cloudSaves: CloudSaveMeta[],
  slots: readonly SaveSlotId[],
): SlotSyncSummary[] => {
  const localBySlot = new Map(localSaves.map((item) => [item.slot, item]))
  const cloudBySlot = new Map(cloudSaves.map((item) => [item.slot, item]))

  return slots.map((slot) => {
    const local = localBySlot.get(slot) ?? null
    const cloud = cloudBySlot.get(slot) ?? null

    if (!local && !cloud) {
      return { slot, status: 'in-sync', local: null, cloud: null }
    }
    if (local && !cloud) {
      return { slot, status: 'local-only', local, cloud: null }
    }
    if (!local && cloud) {
      return { slot, status: 'cloud-only', local: null, cloud }
    }

    if (local && cloud) {
      const localUnchangedSinceSync = Boolean(
        local.syncedSha256 && local.syncedAt === local.updatedAt,
      )
      if (local.syncedSha256 === cloud.sha256 && localUnchangedSinceSync) {
        return { slot, status: 'in-sync', local, cloud }
      }
      if (local.syncedSha256 === cloud.sha256) {
        return { slot, status: 'local-ahead', local, cloud }
      }
      if (local.syncedSha256 && local.syncedSha256 !== cloud.sha256 && !localUnchangedSinceSync) {
        return { slot, status: 'conflict', local, cloud }
      }
      return cloud.updatedAt > local.updatedAt
        ? { slot, status: 'cloud-ahead', local, cloud }
        : { slot, status: 'conflict', local, cloud }
    }

    return { slot, status: 'in-sync', local, cloud }
  })
}

/**
 * Determines whether a primary cloud slot (`dos` or `sram`) should be pulled automatically
 * before launching the emulator, without overwriting unsynced local progress.
 */
export const shouldAutoPullCloudSlot = (
  local: LocalSaveRecord | null,
  cloud: CloudSaveMeta | null,
): boolean => {
  if (!cloud) return false
  if (!local) return true

  // Replace stale empty DOS directory-only archives with a real cloud save
  if (local.slot === 'dos' && !hasMeaningfulDosSaveChanges(local.data)) {
    return true
  }

  const localUnchangedSinceSync = Boolean(local.syncedSha256 && local.syncedAt === local.updatedAt)
  if (localUnchangedSinceSync && local.syncedSha256 !== cloud.sha256) {
    return true
  }

  // Never synced locally yet, and the cloud version is strictly newer
  if (!local.syncedSha256 && cloud.updatedAt > local.updatedAt) {
    return true
  }

  return false
}

/**
 * Avoids redundant IndexedDB writes and cloud uploads when a periodic/background
 * capture produces the exact same binary digest as the existing slot.
 */
export const shouldPersistSlotUpdate = (
  existing: Pick<LocalSaveRecord, 'sha256'> | null,
  nextSha256: string,
): boolean => {
  if (!nextSha256) return false
  return existing?.sha256 !== nextSha256
}

/**
 * Restores an autosave state on launch unless a strictly newer SRAM save (> 5 s newer)
 * was explicitly pulled or imported, preventing an older state from masking newer progress.
 */
export const shouldAutoRestoreAutosave = (
  autosave: Pick<LocalSaveRecord, 'data' | 'updatedAt'> | null,
  sram: Pick<LocalSaveRecord, 'updatedAt'> | null,
): boolean => {
  if (!autosave || autosave.data.byteLength === 0) return false
  if (!sram) return true
  const autoMs = Date.parse(autosave.updatedAt)
  const sramMs = Date.parse(sram.updatedAt)
  if (Number.isFinite(autoMs) && Number.isFinite(sramMs) && sramMs - autoMs > 5_000) {
    return false
  }
  return true
}
