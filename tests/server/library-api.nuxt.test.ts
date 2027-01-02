import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import deleteLibraryHandler from '../../server/api/library/[gameHash].delete'
import getLibraryHandler from '../../server/api/library/index.get'
import putLibraryHandler from '../../server/api/library/index.put'
import putSlotHandler from '../../server/api/saves/[gameHash]/[slot].put'
import { createSessionToken, SYNC_COOKIE_NAME } from '../../server/utils/sync-auth'

const HASH_ONE = '111122223333444455556666777788889999aaaabbbbccccddddeeeeffff0001'
const HASH_TWO = '111122223333444455556666777788889999aaaabbbbccccddddeeeeffff0002'

const createMockEvent = (
  options: {
    method?: string
    url?: string
    headers?: Record<string, string>
    body?: Buffer | string
    params?: Record<string, string>
  } = {},
) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = options.method ?? 'GET'
  req.url = options.url ?? '/'
  req.headers = { ...options.headers }
  if (options.body !== undefined) {
    const buf = typeof options.body === 'string' ? Buffer.from(options.body, 'utf8') : options.body
    req.headers['content-length'] = String(buf.byteLength)
    req.push(buf)
    req.push(null)
  }
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  if (options.params) {
    event.context.params = options.params
  }
  return event
}

describe('/api/library cloud history endpoints', () => {
  let tempDir = ''
  let authCookie = ''
  const originalEnv = { ...process.env }

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'games-lab-library-'))
    process.env.NUXT_SYNC_PASSWORD = 'test-library-password'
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

  it('rejects unauthenticated requests and fails closed when sync password is unset', async () => {
    await expect(getLibraryHandler(createMockEvent({ url: '/api/library' }))).rejects.toMatchObject(
      { statusCode: 401 },
    )

    delete process.env.NUXT_SYNC_PASSWORD
    await expect(
      getLibraryHandler(createMockEvent({ url: '/api/library', headers: { cookie: authCookie } })),
    ).rejects.toMatchObject({ statusCode: 503 })
  })

  it('stores, merges, enriches from cloud saves, and deletes history entries without storing ROM bytes', async () => {
    // 1. Seed a cloud save for HASH_TWO without any library entry yet
    await putSlotHandler(
      createMockEvent({
        method: 'PUT',
        url: `/api/saves/${HASH_TWO}/sram`,
        params: { gameHash: HASH_TWO, slot: 'sram' },
        headers: {
          cookie: authCookie,
          'x-game-title': encodeURIComponent('Zelda A Link to the Past'),
          'x-system-id': 'snes',
        },
        body: Buffer.from('zelda-sram-data'),
      }),
    )

    // 2. PUT history entry for HASH_ONE (including unsafe cover URL that must be stripped)
    const putRes = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: {
          cookie: authCookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_ONE,
              linkedHashes: [HASH_TWO, 'invalid-short'],
              title: 'Chrono Trigger',
              systemId: 'snes',
              fileName: 'Chrono_Trigger.sfc',
              sizeBytes: 4_194_304,
              description: 'RPG temporel culte',
              releaseYear: 1995,
              genres: ['RPG', 'Adventure'],
              coverUrl: 'javascript:alert(1)',
              dosCycles: 'invalid-cycles',
              dosMouseMode: 'invalid-mode',
              favorite: true,
              addedAt: '2026-12-18T10:00:00.000Z',
              lastPlayedAt: '2026-12-19T08:00:00.000Z',
              playTimeSeconds: 320,
              updatedAt: '2026-12-19T08:00:00.000Z',
            },
            {
              gameHash: 'invalid-short',
              title: 'Ignored',
              systemId: 'snes',
            },
          ],
        }),
      }),
    )

    expect(putRes.games).toHaveLength(2)
    const chrono = putRes.games.find((g) => g.gameHash === HASH_ONE)
    const zelda = putRes.games.find((g) => g.gameHash === HASH_TWO)
    expect(chrono?.title).toBe('Chrono Trigger')
    expect(chrono?.linkedHashes).toEqual([HASH_TWO])
    expect(chrono?.releaseYear).toBe(1995)
    expect(chrono?.genres).toEqual(['RPG', 'Adventure'])
    expect(chrono?.coverUrl).toBeUndefined()
    expect(chrono?.dosCycles).toBeUndefined()
    expect(chrono?.dosMouseMode).toBeUndefined()
    expect(chrono?.favorite).toBe(true)
    expect(zelda?.title).toBe('Zelda A Link to the Past')
    expect(zelda?.cloudSaveSlots).toEqual(['sram'])

    // 3. Merge newer update from another device
    const mergeRes = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: {
          cookie: authCookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_ONE,
              title: 'Chrono Trigger FR',
              systemId: 'snes',
              fileName: 'Chrono_Trigger.sfc',
              sizeBytes: 4_194_304,
              coverUrl: 'https://example.com/chrono.png',
              dosCycles: 'fixed 15000',
              dosMouseMode: 'direct',
              favorite: true,
              addedAt: '2026-12-18T10:00:00.000Z',
              lastPlayedAt: '2026-12-19T09:00:00.000Z',
              playTimeSeconds: 500,
              updatedAt: '2026-12-19T09:00:00.000Z',
            },
          ],
        }),
      }),
    )

    const mergedChrono = mergeRes.games.find((g) => g.gameHash === HASH_ONE)
    expect(mergedChrono?.title).toBe('Chrono Trigger FR')
    expect(mergedChrono?.coverUrl).toBe('https://example.com/chrono.png')
    expect(mergedChrono?.dosCycles).toBe('fixed 15000')
    expect(mergedChrono?.dosMouseMode).toBe('direct')
    expect(mergedChrono?.description).toBe('RPG temporel culte')
    expect(mergedChrono?.playTimeSeconds).toBe(500)

    // 4. GET lists both entries with private, no-store header
    const getEvent = createMockEvent({
      url: '/api/library',
      headers: { cookie: authCookie },
    })
    const listRes = await getLibraryHandler(getEvent)
    expect(listRes.games).toHaveLength(2)
    expect(getEvent.node.res.getHeader('cache-control')).toBe('private, no-store')

    // 5. DELETE removes HASH_ONE cleanly and rejects invalid hash
    const delRes = await deleteLibraryHandler(
      createMockEvent({
        method: 'DELETE',
        url: `/api/library/${HASH_ONE}`,
        params: { gameHash: HASH_ONE },
        headers: { cookie: authCookie },
      }),
    )
    expect(delRes).toEqual({ deleted: true })

    await expect(
      deleteLibraryHandler(
        createMockEvent({
          method: 'DELETE',
          url: '/api/library/bad',
          params: { gameHash: 'bad' },
          headers: { cookie: authCookie },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('migrates legacy raw-bin save folders and renames readable save folders when game title changes', async () => {
    // Seed a legacy <hash64> directory containing only sram.bin (no .meta.json)
    const legacyDir = join(tempDir, HASH_ONE)
    await mkdir(legacyDir, { recursive: true })
    await writeFile(join(legacyDir, 'sram.bin'), Buffer.from('chrono-raw-sram'))

    // PUT library entry with title -> backfills meta and migrates folder to readable name
    await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: {
          cookie: authCookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_ONE,
              title: 'Chrono Trigger',
              systemId: 'snes',
              fileName: 'Chrono_Trigger.sfc',
              sizeBytes: 4_194_304,
              favorite: false,
              addedAt: '2026-12-18T10:00:00.000Z',
              lastPlayedAt: '2026-12-19T08:00:00.000Z',
              playTimeSeconds: 60,
              updatedAt: '2026-12-19T08:00:00.000Z',
            },
          ],
        }),
      }),
    )

    expect((await readdir(tempDir)).sort()).toEqual([
      'library-history.json',
      'snes-chrono-trigger-11112222',
    ])

    // Rename game title in library -> save folder follows atomically
    await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: {
          cookie: authCookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_ONE,
              title: 'Chrono Trigger FR',
              systemId: 'snes',
              fileName: 'Chrono_Trigger.sfc',
              sizeBytes: 4_194_304,
              favorite: false,
              addedAt: '2026-12-18T10:00:00.000Z',
              lastPlayedAt: '2026-12-19T09:00:00.000Z',
              playTimeSeconds: 90,
              updatedAt: '2026-12-19T09:00:00.000Z',
            },
          ],
        }),
      }),
    )

    expect((await readdir(tempDir)).sort()).toEqual([
      'library-history.json',
      'snes-chrono-trigger-fr-11112222',
    ])
  })
})
