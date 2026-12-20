import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearServerBiosMemoryCache,
  deleteBiosFile,
  importBiosFile,
  listBiosForSystem,
  loadMergedBiosBinariesForSystem,
  readBiosBinariesForSystem,
} from '../../app/utils/bios-storage'
import { GAMES_LAB_DB_NAME } from '../../app/utils/rom-storage'

const clearDb = () =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(GAMES_LAB_DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })

describe('bios-storage (local OPFS / IndexedDB)', () => {
  beforeEach(async () => {
    clearServerBiosMemoryCache()
    await clearDb()
  })

  afterEach(async () => {
    clearServerBiosMemoryCache()
    await clearDb()
  })

  it('imports, lists, reads, and deletes local BIOS files per system', async () => {
    const bytes = new Uint8Array([0x50, 0x53, 0x58, 0x01, 0x02, 0x03])
    const ps1Bios = new File([bytes], 'scph5501.bin')

    const record = await importBiosFile('ps1', ps1Bios)
    expect(record.systemId).toBe('ps1')
    expect(record.fileName).toBe('scph5501.bin')
    expect(record.sizeBytes).toBe(bytes.byteLength)

    const listed = await listBiosForSystem('ps1')
    expect(listed).toHaveLength(1)
    expect(listed[0]?.fileName).toBe('scph5501.bin')
    expect(await listBiosForSystem('lynx')).toHaveLength(0)

    const loaded = await readBiosBinariesForSystem('ps1')
    expect(loaded).toHaveLength(1)
    expect(loaded[0]?.fileName).toBe('scph5501.bin')
    expect(Array.from(loaded[0]?.data ?? [])).toEqual(Array.from(bytes))

    await deleteBiosFile('ps1', 'scph5501.bin')
    expect(await listBiosForSystem('ps1')).toHaveLength(0)
    expect(await readBiosBinariesForSystem('ps1')).toHaveLength(0)
  })

  it('rejects empty BIOS files and sanitizes unsafe file names', async () => {
    const empty = new File([], 'empty.bin')
    await expect(importBiosFile('ps1', empty)).rejects.toThrow(/vide/)

    const traversal = new File([new Uint8Array([1, 2])], '../../evil bios!.bin')
    const saved = await importBiosFile('lynx', traversal)
    expect(saved.fileName).toBe('evil_bios_.bin')
  })

  it('merges local OPFS BIOS with private server BIOS while giving local files priority', async () => {
    const localOverride = new Uint8Array([1, 2, 3, 4])
    await importBiosFile('amiga', new File([localOverride], 'kick34005.A500'))

    const serverOnlyBytes = new Uint8Array([9, 8, 7, 6])
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/bios/amiga') {
        return new Response(
          JSON.stringify({
            systemId: 'amiga',
            files: [
              {
                fileName: 'kick34005.A500',
                label: 'Kickstart 1.3',
                sizeBytes: 4,
                md5: 'aaa',
                transformed: 'none',
              },
              {
                fileName: 'kick40063.A600',
                label: 'Kickstart 3.1',
                sizeBytes: 4,
                md5: 'bbb',
                transformed: 'none',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (url === '/api/bios/amiga/kick40063.A600') {
        return new Response(serverOnlyBytes, { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    const merged = await loadMergedBiosBinariesForSystem('amiga', {
      includeServerBios: true,
      fetchImpl: fetchMock,
    })

    expect(merged.localCount).toBe(1)
    expect(merged.serverCount).toBe(1)
    expect(merged.files.map((f) => f.fileName).sort()).toEqual(['kick34005.A500', 'kick40063.A600'])
    const kick13 = merged.files.find((f) => f.fileName === 'kick34005.A500')
    expect(Array.from(kick13?.data ?? [])).toEqual([1, 2, 3, 4])
    const kick31 = merged.files.find((f) => f.fileName === 'kick40063.A600')
    expect(Array.from(kick31?.data ?? [])).toEqual([9, 8, 7, 6])
    // Local file must never be re-downloaded from server
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bios/amiga/kick34005.A500', expect.anything())

    // Second call serves server binary from memory cache without re-downloading it
    fetchMock.mockClear()
    const mergedCached = await loadMergedBiosBinariesForSystem('amiga', {
      includeServerBios: true,
      fetchImpl: fetchMock,
    })
    expect(mergedCached.serverCount).toBe(1)
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bios/amiga/kick40063.A600', expect.anything())

    // Disabling server BIOS falls back to local-only
    const localOnly = await loadMergedBiosBinariesForSystem('amiga', {
      includeServerBios: false,
      fetchImpl: fetchMock,
    })
    expect(localOnly.files.map((f) => f.fileName)).toEqual(['kick34005.A500'])
    expect(localOnly.serverCount).toBe(0)
  })
})
