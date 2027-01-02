import 'fake-indexeddb/auto'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  deleteLibraryGame,
  GAMES_LAB_DB_NAME,
  getLibraryGame,
  getStorageUsageEstimate,
  importRomFile,
  listLibraryGames,
  readRomBinary,
  updateLibraryGame,
} from '../../app/utils/rom-storage'
import {
  CloudSaveConflictError,
  deleteLocalSlot,
  listLocalSavesForGame,
  loadLocalSlot,
  pullSlotFromCloud,
  pushSlotToCloud,
  reconcileGameSaves,
  saveLocalSlot,
  shouldAutoPullCloudSlot,
  shouldAutoRestoreAutosave,
  shouldPersistSlotUpdate,
} from '../../app/utils/save-store'

const clearIndexedDb = () =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(GAMES_LAB_DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })

describe('rom-storage & save-store', () => {
  beforeEach(async () => {
    await clearIndexedDb()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await clearIndexedDb()
  })

  it('imports, reads, updates, and deletes ROMs in local library (IDB fallback)', async () => {
    const payload = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05])
    const file = new File([payload], 'Super_Mario_World_(USA).sfc', {
      type: 'application/octet-stream',
    })

    const game = await importRomFile(file)
    expect(game.systemId).toBe('snes')
    expect(game.title).toBe('Super Mario World')
    expect(game.sizeBytes).toBe(5)
    expect(game.gameHash).toMatch(/^[a-f0-9]{64}$/)

    const loadedBytes = await readRomBinary(game.gameHash)
    expect(loadedBytes).toEqual(payload)

    const listed = await listLibraryGames()
    expect(listed).toHaveLength(1)

    const updated = await updateLibraryGame(game.gameHash, {
      title: 'SMW Kaizo',
      favorite: true,
      playTimeSeconds: 120,
    })
    expect(updated?.title).toBe('SMW Kaizo')
    expect(updated?.favorite).toBe(true)

    const usage = await getStorageUsageEstimate()
    expect(usage.libraryBytes).toBe(5)

    await saveLocalSlot({
      gameHash: game.gameHash,
      slot: 'sram',
      data: new Uint8Array([9, 8, 7]),
    })
    expect(await listLocalSavesForGame(game.gameHash)).toHaveLength(1)

    await deleteLibraryGame(game.gameHash, true)
    expect(await getLibraryGame(game.gameHash)).toBeNull()
    expect(await readRomBinary(game.gameHash)).toBeNull()
    expect(await listLocalSavesForGame(game.gameHash)).toHaveLength(0)
  })

  it('rejects unsupported file formats, standalone .cue, and empty files on import', async () => {
    const unknown = new File([new Uint8Array([1, 2])], 'notes.pdf')
    await expect(importRomFile(unknown)).rejects.toThrow(/Format non reconnu/)

    const loneCue = new File([strToU8('FILE "game.bin" BINARY')], 'game.cue')
    await expect(importRomFile(loneCue)).rejects.toThrow(/\.bin/)

    const empty = new File([], 'empty.gba')
    await expect(importRomFile(empty)).rejects.toThrow(/vide/)
  })

  it('imports zipped PS1 CUE+BIN bundles intact as a single PS1 entry', async () => {
    const cueZip = zipSync({
      'Crash Bandicoot (Europe).cue': strToU8('FILE "Crash Bandicoot (Europe).bin" BINARY\n'),
      'Crash Bandicoot (Europe).bin': new Uint8Array([0x00, 0xff, 0xff, 0xff]),
    })
    const file = new File([cueZip], 'crash.zip', { type: 'application/zip' })
    const game = await importRomFile(file)
    expect(game.systemId).toBe('ps1')
    expect(game.title).toBe('Crash Bandicoot')
    expect(game.fileName).toBe('crash.zip')
  })

  it('imports raw MS-DOS ZIP with ranked executables and auto-extracts zipped console ROMs', async () => {
    const dosZipBytes = zipSync({
      'DOOM/SETUP.EXE': strToU8('MZ-SETUP'),
      'DOOM/DOOM.EXE': strToU8('MZ-DOOM'),
    })
    const dosFile = new File([dosZipBytes], 'doom.zip', { type: 'application/zip' })
    const dosGame = await importRomFile(dosFile)

    expect(dosGame.systemId).toBe('dos')
    expect(dosGame.dosExecutable).toBe('DOOM/DOOM.EXE')
    expect(dosGame.dosExecutables).toEqual(['DOOM/DOOM.EXE', 'DOOM/SETUP.EXE'])

    const gbaRomBytes = new Uint8Array([1, 2, 3, 4, 5, 6])
    const gbaZipBytes = zipSync({
      'Metroid_Fusion_(USA).gba': gbaRomBytes,
    })
    const gbaZipFile = new File([gbaZipBytes], 'metroid.zip', { type: 'application/zip' })
    const gbaGame = await importRomFile(gbaZipFile)

    expect(gbaGame.systemId).toBe('gba')
    expect(gbaGame.title).toBe('Metroid Fusion')
    expect(await readRomBinary(gbaGame.gameHash)).toEqual(gbaRomBytes)
  })

  it('persists local saves, reconciles statuses, and handles cloud push/pull/conflict', async () => {
    const hash = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    const sramBytes = new Uint8Array([10, 20, 30, 40])

    const saved = await saveLocalSlot({
      gameHash: hash,
      slot: 'sram',
      data: sramBytes,
      updatedAt: '2026-12-18T12:00:00.000Z',
    })
    expect(saved.sizeBytes).toBe(4)

    const loaded = await loadLocalSlot(hash, 'sram')
    expect(loaded?.data).toEqual(sramBytes)

    // Mock cloud PUT success
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          save: {
            gameHash: hash,
            slot: 'sram',
            size: 4,
            sha256: 'server-sha-1',
            updatedAt: '2026-12-18T12:00:00.000Z',
            encoding: 'raw',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const cloudMeta = await pushSlotToCloud(saved, { gameTitle: 'Metroid', systemId: 'snes' })
    expect(cloudMeta.sha256).toBe('server-sha-1')
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    const afterPush = await loadLocalSlot(hash, 'sram')
    expect(afterPush?.syncedSha256).toBe('server-sha-1')

    const summaryInSync = reconcileGameSaves(
      afterPush ? [afterPush] : [],
      [cloudMeta],
      ['sram', 'slot-1'],
    )
    expect(summaryInSync[0]?.status).toBe('in-sync')
    expect(summaryInSync[1]?.status).toBe('in-sync')

    // Mock 409 Conflict
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            serverMeta: {
              gameHash: hash,
              slot: 'sram',
              size: 4,
              sha256: 'server-sha-2',
              updatedAt: '2026-12-18T14:00:00.000Z',
              encoding: 'raw',
            },
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    expect(afterPush).not.toBeNull()
    if (!afterPush) return
    await expect(pushSlotToCloud(afterPush)).rejects.toBeInstanceOf(CloudSaveConflictError)

    // Mock cloud GET pull
    const pulledBytes = new Uint8Array([99, 88, 77])
    fetchSpy.mockResolvedValueOnce(
      new Response(pulledBytes, {
        status: 200,
        headers: {
          'x-save-encoding': 'raw',
          'x-save-sha256': 'server-sha-2',
          'x-save-updated-at': '2026-12-18T14:00:00.000Z',
        },
      }),
    )

    const pulled = await pullSlotFromCloud(hash, 'sram')
    expect(pulled.data).toEqual(pulledBytes)
    expect(pulled.syncedSha256).toBe('server-sha-2')

    await deleteLocalSlot(hash, 'sram')
    expect(await loadLocalSlot(hash, 'sram')).toBeNull()
  })

  it('auto-pulls cloud primary slots when absent, newer, or replacing an empty DOS archive without clobbering unsynced local changes', () => {
    const hash = 'f'.repeat(64)
    const cloudMeta = {
      gameHash: hash,
      slot: 'dos' as const,
      size: 82_000,
      sha256: 'cloud-sha-2',
      updatedAt: '2026-12-28T22:00:00.000Z',
      encoding: 'gzip' as const,
    }
    const realDosZip = zipSync({ 'LandsOL/_SAVE000.DAT': strToU8('REAL-SAVE') })
    const emptyDosZip = zipSync({ 'LandsOL/': new Uint8Array(0) })

    // Missing locally -> pull
    expect(shouldAutoPullCloudSlot(null, cloudMeta)).toBe(true)
    expect(shouldAutoPullCloudSlot(null, null)).toBe(false)

    // Empty DOS directory-only archive locally -> pull real cloud save
    expect(
      shouldAutoPullCloudSlot(
        {
          key: `${hash}:dos`,
          gameHash: hash,
          slot: 'dos',
          data: emptyDosZip,
          sha256: 'local-empty',
          updatedAt: '2026-12-28T22:05:00.000Z',
          sizeBytes: emptyDosZip.byteLength,
        },
        cloudMeta,
      ),
    ).toBe(true)

    // Unchanged since previous sync and cloud moved ahead -> pull
    expect(
      shouldAutoPullCloudSlot(
        {
          key: `${hash}:dos`,
          gameHash: hash,
          slot: 'dos',
          data: realDosZip,
          sha256: 'local-real',
          updatedAt: '2026-12-28T21:00:00.000Z',
          sizeBytes: realDosZip.byteLength,
          syncedSha256: 'cloud-sha-1',
          syncedAt: '2026-12-28T21:00:00.000Z',
        },
        cloudMeta,
      ),
    ).toBe(true)

    // Already in sync -> do not pull
    expect(
      shouldAutoPullCloudSlot(
        {
          key: `${hash}:dos`,
          gameHash: hash,
          slot: 'dos',
          data: realDosZip,
          sha256: 'local-real',
          updatedAt: '2026-12-28T22:00:00.000Z',
          sizeBytes: realDosZip.byteLength,
          syncedSha256: 'cloud-sha-2',
          syncedAt: '2026-12-28T22:00:00.000Z',
        },
        cloudMeta,
      ),
    ).toBe(false)

    // Locally modified since last sync -> do not clobber automatically
    expect(
      shouldAutoPullCloudSlot(
        {
          key: `${hash}:dos`,
          gameHash: hash,
          slot: 'dos',
          data: realDosZip,
          sha256: 'local-modified',
          updatedAt: '2026-12-28T22:10:00.000Z',
          sizeBytes: realDosZip.byteLength,
          syncedSha256: 'cloud-sha-1',
          syncedAt: '2026-12-28T21:00:00.000Z',
        },
        cloudMeta,
      ),
    ).toBe(false)
  })

  it('deduplicates autosave/SRAM writes and protects newer SRAM from older autosave restores', () => {
    expect(shouldPersistSlotUpdate(null, 'sha-1')).toBe(true)
    expect(shouldPersistSlotUpdate({ sha256: 'sha-1' }, 'sha-1')).toBe(false)
    expect(shouldPersistSlotUpdate({ sha256: 'sha-1' }, 'sha-2')).toBe(true)
    expect(shouldPersistSlotUpdate(null, '')).toBe(false)

    const stateBytes = new Uint8Array([1, 2, 3])
    expect(
      shouldAutoRestoreAutosave({ data: stateBytes, updatedAt: '2027-01-02T01:00:00.000Z' }, null),
    ).toBe(true)
    expect(
      shouldAutoRestoreAutosave(
        { data: new Uint8Array(0), updatedAt: '2027-01-02T01:00:00.000Z' },
        null,
      ),
    ).toBe(false)
    // Same timestamp or within 5s window -> restore autosave
    expect(
      shouldAutoRestoreAutosave(
        { data: stateBytes, updatedAt: '2027-01-02T01:00:00.000Z' },
        { updatedAt: '2027-01-02T01:00:03.000Z' },
      ),
    ).toBe(true)
    // Strictly newer SRAM (> 5s newer than autosave) -> keep newer SRAM instead of restoring older state
    expect(
      shouldAutoRestoreAutosave(
        { data: stateBytes, updatedAt: '2027-01-02T01:00:00.000Z' },
        { updatedAt: '2027-01-02T01:05:00.000Z' },
      ),
    ).toBe(false)
  })
})
