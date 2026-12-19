import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  deleteBiosFile,
  importBiosFile,
  listBiosForSystem,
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
    await clearDb()
  })

  afterEach(async () => {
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
})
