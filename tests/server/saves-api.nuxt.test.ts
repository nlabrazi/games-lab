import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import deleteSlotHandler from '../../server/api/saves/[gameHash]/[slot].delete'
import getSlotHandler from '../../server/api/saves/[gameHash]/[slot].get'
import putSlotHandler from '../../server/api/saves/[gameHash]/[slot].put'
import listSavesHandler from '../../server/api/saves/index.get'
import {
  buildGameDirectoryName,
  slugifySaveTitle,
  validateGameHash,
  validateSaveSlot,
} from '../../server/utils/save-storage'
import { createSessionToken, SYNC_COOKIE_NAME } from '../../server/utils/sync-auth'

const SAMPLE_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'

const createMockEvent = (
  options: {
    method?: string
    url?: string
    headers?: Record<string, string>
    body?: Buffer
    params?: Record<string, string>
  } = {},
) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = options.method ?? 'GET'
  req.url = options.url ?? '/'
  req.headers = { ...options.headers }
  if (options.body) {
    req.headers['content-length'] = String(options.body.byteLength)
    req.push(options.body)
    req.push(null)
  }
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  if (options.params) {
    event.context.params = options.params
  }
  return event
}

describe('/api/saves endpoints', () => {
  let tempDir = ''
  let authCookie = ''
  const originalEnv = { ...process.env }

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'games-lab-saves-'))
    process.env.NUXT_SYNC_PASSWORD = 'test-sync-password'
    process.env.NUXT_SAVES_DIR = tempDir
    const token = createSessionToken(createMockEvent())
    authCookie = `${SYNC_COOKIE_NAME}=${token}`
  })

  afterEach(async () => {
    process.env = { ...originalEnv }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  })

  it('rejects unauthenticated requests and invalid hashes or slots', async () => {
    const unauth = createMockEvent({ url: '/api/saves' })
    await expect(listSavesHandler(unauth)).rejects.toMatchObject({ statusCode: 401 })

    expect(() => validateGameHash('../etc/passwd')).toThrow()
    expect(() => validateGameHash('short')).toThrow()
    expect(() => validateSaveSlot('arbitrary')).toThrow()
    expect(validateGameHash(SAMPLE_HASH)).toBe(SAMPLE_HASH)
    expect(validateSaveSlot('sram')).toBe('sram')
  })

  it('supports PUT, GET, list, conflict detection (409), and DELETE', async () => {
    const payload1 = Buffer.from('snes-sram-v1-data')
    const put1 = createMockEvent({
      method: 'PUT',
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: {
        cookie: authCookie,
        'x-save-encoding': 'gzip',
        'x-game-title': encodeURIComponent('Super Metroid'),
        'x-system-id': 'snes',
      },
      body: payload1,
    })

    const res1 = await putSlotHandler(put1)
    expect(res1.success).toBe(true)
    expect(res1.save.gameHash).toBe(SAMPLE_HASH)
    expect(res1.save.slot).toBe('sram')
    expect(res1.save.size).toBe(payload1.byteLength)
    expect(res1.save.encoding).toBe('gzip')
    expect(res1.save.gameTitle).toBe('Super Metroid')
    expect(res1.save.systemId).toBe('snes')

    // Stored on disk inside a human-readable directory (<systemId>-<slug>-<hash8>)
    expect(await readdir(tempDir)).toEqual(['snes-super-metroid-a1b2c3d4'])

    const get1 = createMockEvent({
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: { cookie: authCookie },
    })
    const downloaded = await getSlotHandler(get1)
    expect(Buffer.compare(downloaded, payload1)).toBe(0)
    expect(get1.node.res.getHeader('x-save-sha256')).toBe(res1.save.sha256)
    expect(get1.node.res.getHeader('x-save-encoding')).toBe('gzip')

    const listAll = createMockEvent({
      url: '/api/saves',
      headers: { cookie: authCookie },
    })
    const listed = await listSavesHandler(listAll)
    expect(listed.saves).toHaveLength(1)
    expect(listed.saves[0]?.sha256).toBe(res1.save.sha256)

    const listFiltered = createMockEvent({
      url: `/api/saves?gameHash=${SAMPLE_HASH}`,
      headers: { cookie: authCookie },
    })
    expect((await listSavesHandler(listFiltered)).saves).toHaveLength(1)

    // Optimistic conflict check
    const conflictPut = createMockEvent({
      method: 'PUT',
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: {
        cookie: authCookie,
        'x-expected-sha256': '00000000000000000000000000000000',
      },
      body: Buffer.from('stale-overwrite'),
    })
    await expect(putSlotHandler(conflictPut)).rejects.toMatchObject({ statusCode: 409 })

    // Valid update with matching expectedSha256
    const payload2 = Buffer.from('snes-sram-v2-data')
    const put2 = createMockEvent({
      method: 'PUT',
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: {
        cookie: authCookie,
        'x-expected-sha256': res1.save.sha256,
      },
      body: payload2,
    })
    const res2 = await putSlotHandler(put2)
    expect(res2.save.sha256).not.toBe(res1.save.sha256)
    // Preserves previously recorded gameTitle/systemId and readable directory when headers are omitted
    expect(res2.save.gameTitle).toBe('Super Metroid')
    expect(res2.save.systemId).toBe('snes')
    expect(await readdir(tempDir)).toEqual(['snes-super-metroid-a1b2c3d4'])

    // Delete slot (and cleans up the now-empty game folder)
    const del = createMockEvent({
      method: 'DELETE',
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: { cookie: authCookie },
    })
    expect(await deleteSlotHandler(del)).toEqual({ deleted: true })
    expect(await readdir(tempDir)).toEqual([])

    // Missing after delete -> 404
    const getMissing = createMockEvent({
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: { cookie: authCookie },
    })
    await expect(getSlotHandler(getMissing)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('rejects oversized payloads with 413', async () => {
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1)
    const putLarge = createMockEvent({
      method: 'PUT',
      url: `/api/saves/${SAMPLE_HASH}/sram`,
      params: { gameHash: SAMPLE_HASH, slot: 'sram' },
      headers: { cookie: authCookie },
      body: oversized,
    })
    await expect(putSlotHandler(putLarge)).rejects.toMatchObject({ statusCode: 413 })
  })

  it('builds safe ASCII directory slugs and falls back cleanly when metadata is absent', () => {
    expect(slugifySaveTitle("L'Épopée de Pokémon : Émeraude (FR)!")).toBe(
      'l-epopee-de-pokemon-emeraude-fr',
    )
    expect(
      buildGameDirectoryName(SAMPLE_HASH, {
        systemId: 'ps1',
        gameTitle: "Disney's Hercules",
      }),
    ).toBe('ps1-disney-s-hercules-a1b2c3d4')
    expect(buildGameDirectoryName(SAMPLE_HASH, { systemId: 'invalid-sys' })).toBe(SAMPLE_HASH)
    expect(buildGameDirectoryName(SAMPLE_HASH, { gameTitle: 'Lands of Lore' })).toBe(
      'lands-of-lore-a1b2c3d4',
    )
  })

  it('reads and automatically migrates legacy <hash64> save directories', async () => {
    const legacyHash = 'b85fa0357f4860b705e94b70c86e8871d993826b3f89b0bdb0e6adffb6ee481c'
    const legacyDir = join(tempDir, legacyHash)
    await mkdir(legacyDir, { recursive: true })
    const rawPayload = Buffer.from('legacy-ps1-sram')
    await writeFile(join(legacyDir, 'sram.bin'), rawPayload)
    await writeFile(
      join(legacyDir, 'sram.meta.json'),
      JSON.stringify({
        gameHash: legacyHash,
        slot: 'sram',
        size: rawPayload.byteLength,
        sha256: 'deadbeef',
        updatedAt: '2026-12-20T20:00:07.001Z',
        encoding: 'raw',
        gameTitle: "Disney's Hercules",
        systemId: 'ps1',
      }),
      'utf8',
    )

    // 1. Direct GET works seamlessly before migration
    const directGet = createMockEvent({
      url: `/api/saves/${legacyHash}/sram`,
      params: { gameHash: legacyHash, slot: 'sram' },
      headers: { cookie: authCookie },
    })
    expect(Buffer.compare(await getSlotHandler(directGet), rawPayload)).toBe(0)

    // 2. Listing all saves migrates the legacy folder in place to readable naming
    const listAll = createMockEvent({
      url: '/api/saves',
      headers: { cookie: authCookie },
    })
    const listed = await listSavesHandler(listAll)
    expect(listed.saves).toHaveLength(1)
    expect(listed.saves[0]?.gameHash).toBe(legacyHash)
    expect(await readdir(tempDir)).toEqual(['ps1-disney-s-hercules-b85fa035'])

    // 3. Subsequent GET still resolves the migrated directory by full gameHash
    const postMigrateGet = createMockEvent({
      url: `/api/saves/${legacyHash}/sram`,
      params: { gameHash: legacyHash, slot: 'sram' },
      headers: { cookie: authCookie },
    })
    expect(Buffer.compare(await getSlotHandler(postMigrateGet), rawPayload)).toBe(0)
  })

  it('disambiguates two distinct games sharing the same 8-char hash prefix', async () => {
    const hashA = 'aabbccdd000000000000000000000001'
    const hashB = 'aabbccdd000000000000000000000002'

    await putSlotHandler(
      createMockEvent({
        method: 'PUT',
        url: `/api/saves/${hashA}/sram`,
        params: { gameHash: hashA, slot: 'sram' },
        headers: {
          cookie: authCookie,
          'x-game-title': encodeURIComponent('Super Mario World'),
          'x-system-id': 'snes',
        },
        body: Buffer.from('save-a'),
      }),
    )

    await putSlotHandler(
      createMockEvent({
        method: 'PUT',
        url: `/api/saves/${hashB}/sram`,
        params: { gameHash: hashB, slot: 'sram' },
        headers: {
          cookie: authCookie,
          'x-game-title': encodeURIComponent('Super Mario World'),
          'x-system-id': 'snes',
        },
        body: Buffer.from('save-b'),
      }),
    )

    const dirs = (await readdir(tempDir)).sort()
    expect(dirs).toEqual([
      'snes-super-mario-world-aabbccdd',
      'snes-super-mario-world-aabbccdd00000000',
    ])

    const gotA = await getSlotHandler(
      createMockEvent({
        url: `/api/saves/${hashA}/sram`,
        params: { gameHash: hashA, slot: 'sram' },
        headers: { cookie: authCookie },
      }),
    )
    const gotB = await getSlotHandler(
      createMockEvent({
        url: `/api/saves/${hashB}/sram`,
        params: { gameHash: hashB, slot: 'sram' },
        headers: { cookie: authCookie },
      }),
    )
    expect(gotA.toString()).toBe('save-a')
    expect(gotB.toString()).toBe('save-b')
  })
})
