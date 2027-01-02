import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import getCatalogHandler from '../../server/api/catalog/[gameHash].get'
import getCoverHandler from '../../server/api/covers/[fileName].get'
import deleteLibraryHandler from '../../server/api/library/[gameHash].delete'
import putLibraryHandler from '../../server/api/library/index.put'
import {
  clearCoverStorageCaches,
  detectCoverFormat,
  isAllowedRemoteCoverUrl,
  isLocalCoverUrl,
  MAX_COVER_BYTES,
  persistCoverBytes,
} from '../../server/utils/cover-storage'
import { createSessionToken, SYNC_COOKIE_NAME } from '../../server/utils/sync-auth'

const HASH_PRIMARY = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990001'
const HASH_ALIAS = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555ffff66667777888899990002'

// Minimal valid image headers with >= 12 bytes
const SAMPLE_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
])
const SAMPLE_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
const SAMPLE_WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
])
const SAMPLE_GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary')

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

describe('Persistent local covers (/api/covers) & permanent game catalog (/api/catalog)', () => {
  let tempDir = ''
  let authCookie = ''
  const originalEnv = { ...process.env }

  beforeEach(async () => {
    clearCoverStorageCaches()
    tempDir = await mkdtemp(join(tmpdir(), 'games-lab-covers-'))
    process.env.NUXT_SYNC_PASSWORD = 'test-covers-password'
    process.env.NUXT_SAVES_DIR = tempDir
    const token = createSessionToken(createMockEvent())
    authCookie = `${SYNC_COOKIE_NAME}=${token}`
  })

  afterEach(async () => {
    clearCoverStorageCaches()
    vi.restoreAllMocks()
    process.env = { ...originalEnv }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  it('detects magic bytes safely, validates SSRF allowlist, and rejects oversized or invalid files', async () => {
    expect(detectCoverFormat(SAMPLE_JPEG)).toEqual({ ext: 'jpg', mime: 'image/jpeg' })
    expect(detectCoverFormat(SAMPLE_PNG)).toEqual({ ext: 'png', mime: 'image/png' })
    expect(detectCoverFormat(SAMPLE_WEBP)).toEqual({ ext: 'webp', mime: 'image/webp' })
    expect(detectCoverFormat(SAMPLE_GIF)).toEqual({ ext: 'gif', mime: 'image/gif' })
    expect(detectCoverFormat(Buffer.from('<html>not-an-image</html>'))).toBeNull()

    expect(
      isAllowedRemoteCoverUrl('https://images.igdb.com/igdb/image/upload/t_cover_big/abc.jpg'),
    ).not.toBeNull()
    expect(
      isAllowedRemoteCoverUrl('https://thumbnails.libretro.com/Nintendo/Named_Boxarts/a.png'),
    ).not.toBeNull()
    expect(
      isAllowedRemoteCoverUrl('https://upload.wikimedia.org/wikipedia/commons/a.jpg'),
    ).not.toBeNull()
    expect(isAllowedRemoteCoverUrl('http://images.igdb.com/a.jpg')).toBeNull()
    expect(isAllowedRemoteCoverUrl('https://127.0.0.1/secret.jpg')).toBeNull()
    expect(isAllowedRemoteCoverUrl('https://images.igdb.com:8443/a.jpg')).toBeNull()
    expect(isAllowedRemoteCoverUrl('https://user:pass@images.igdb.com/a.jpg')).toBeNull()
    expect(isAllowedRemoteCoverUrl('https://evil.example/a.jpg')).toBeNull()

    const event = createMockEvent()
    expect(await persistCoverBytes(event, new Uint8Array(MAX_COVER_BYTES + 1))).toBeNull()
    expect(await persistCoverBytes(event, Buffer.from('not-an-image-payload'))).toBeNull()

    const first = await persistCoverBytes(event, SAMPLE_PNG)
    const duplicate = await persistCoverBytes(event, SAMPLE_PNG)
    expect(first).not.toBeNull()
    expect(isLocalCoverUrl(first ?? undefined)).toBe(true)
    expect(duplicate).toBe(first)
  })

  it('downloads allowlisted IGDB covers to local disk, serves them with immutable headers, and persists uploaded >64 KiB WebP data URLs', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(SAMPLE_JPEG, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      }),
    )

    // Create a > 70 KiB WebP payload to prove the legacy 60 KiB inline limit is gone
    const largeWebp = Buffer.concat([SAMPLE_WEBP, Buffer.alloc(75 * 1024, 0x42)])
    const largeDataUrl = `data:image/webp;base64,${largeWebp.toString('base64')}`
    expect(largeDataUrl.length).toBeGreaterThan(95_000)

    const putRes = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: { cookie: authCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_PRIMARY,
              linkedHashes: [HASH_ALIAS],
              title: 'Lands of Lore: The Throne of Chaos',
              systemId: 'dos',
              fileName: 'LOL.zip',
              sizeBytes: 12_000_000,
              description: 'RPG culte de Westwood.',
              coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1lol.jpg',
              releaseYear: 1993,
              genres: ['RPG'],
              metadataValidated: true,
              favorite: true,
              addedAt: '2027-01-01T10:00:00.000Z',
              lastPlayedAt: '2027-01-02T08:00:00.000Z',
              playTimeSeconds: 600,
              updatedAt: '2027-01-02T08:00:00.000Z',
              dosExecutable: 'LANDS.EXE',
              dosCycles: 'auto',
            },
            {
              gameHash: HASH_ALIAS,
              title: 'Custom Cover Game',
              systemId: 'snes',
              fileName: 'custom.sfc',
              sizeBytes: 2_000_000,
              coverUrl: largeDataUrl,
              metadataValidated: true,
              favorite: false,
              addedAt: '2027-01-01T10:00:00.000Z',
              lastPlayedAt: null,
              playTimeSeconds: 0,
              updatedAt: '2027-01-02T08:05:00.000Z',
            },
          ],
        }),
      }),
    )

    expect(fetchSpy).toHaveBeenCalledTimes(1)

    const lol = putRes.games.find((g) => g.gameHash === HASH_PRIMARY)
    const custom = putRes.games.find((g) => g.gameHash === HASH_ALIAS)
    expect(isLocalCoverUrl(lol?.coverUrl)).toBe(true)
    expect(lol?.coverUrl).toMatch(/^\/api\/covers\/[a-f0-9]{32}\.jpg$/)
    expect(isLocalCoverUrl(custom?.coverUrl)).toBe(true)
    expect(custom?.coverUrl).toMatch(/^\/api\/covers\/[a-f0-9]{32}\.webp$/)

    // Verify stored JSON files do not contain raw base64 blobs
    const libraryJson = await readFile(join(tempDir, 'library-history.json'), 'utf8')
    expect(libraryJson).not.toContain('data:image/webp')

    // Serve the localized cover via GET /api/covers/[fileName]
    const fileName = lol?.coverUrl?.replace('/api/covers/', '') ?? ''
    const coverEvent = createMockEvent({
      url: `/api/covers/${fileName}`,
      params: { fileName },
    })
    const coverData = await getCoverHandler(coverEvent)
    expect(Buffer.compare(coverData, SAMPLE_JPEG)).toBe(0)
    expect(coverEvent.node.res.getHeader('content-type')).toBe('image/jpeg')
    expect(coverEvent.node.res.getHeader('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    )
    expect(coverEvent.node.res.getHeader('x-content-type-options')).toBe('nosniff')
    expect(coverEvent.node.res.getHeader('cross-origin-resource-policy')).toBe('same-origin')

    // Reject path traversal & missing cover cleanly
    await expect(
      getCoverHandler(createMockEvent({ params: { fileName: '../library-history.json' } })),
    ).rejects.toMatchObject({ statusCode: 400 })
    await expect(
      getCoverHandler(createMockEvent({ params: { fileName: `${'0'.repeat(32)}.jpg` } })),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('keeps validated entries in game-catalog.json after deleting from active library and blocks raw-import overwrites', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(SAMPLE_PNG, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    )

    // 1. Validate & store primary game with alias
    const initialRes = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: { cookie: authCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_PRIMARY,
              linkedHashes: [HASH_ALIAS],
              title: 'Super Metroid',
              systemId: 'snes',
              fileName: 'SM_USA.sfc',
              sizeBytes: 3_145_728,
              description: 'Chef-d-oeuvre Metroidvania de Nintendo.',
              coverUrl:
                'https://thumbnails.libretro.com/Nintendo/Named_Boxarts/Super%20Metroid.png',
              releaseYear: 1994,
              genres: ['Action', 'Adventure'],
              metadataValidated: true,
              favorite: true,
              addedAt: '2027-01-01T10:00:00.000Z',
              lastPlayedAt: '2027-01-02T09:00:00.000Z',
              playTimeSeconds: 1800,
              updatedAt: '2027-01-02T09:00:00.000Z',
            },
          ],
        }),
      }),
    )
    const savedCover = initialRes.games[0]?.coverUrl
    expect(isLocalCoverUrl(savedCover)).toBe(true)

    // 2. Push an unvalidated raw re-import with newer timestamp -> must NOT clobber validated metadata
    const protectedRes = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: { cookie: authCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_PRIMARY,
              title: 'sm_usa_raw_filename',
              systemId: 'snes',
              fileName: 'sm_usa_raw_filename.sfc',
              sizeBytes: 3_145_728,
              metadataValidated: false,
              favorite: false,
              addedAt: '2027-01-02T10:00:00.000Z',
              lastPlayedAt: null,
              playTimeSeconds: 0,
              updatedAt: '2027-01-02T10:00:00.000Z',
            },
          ],
        }),
      }),
    )
    expect(protectedRes.games[0]?.title).toBe('Super Metroid')
    expect(protectedRes.games[0]?.coverUrl).toBe(savedCover)
    expect(protectedRes.games[0]?.description).toBe('Chef-d-oeuvre Metroidvania de Nintendo.')

    // 3. Delete from active library history -> permanent catalog still resolves exact hash & linked alias
    await deleteLibraryHandler(
      createMockEvent({
        method: 'DELETE',
        url: `/api/library/${HASH_PRIMARY}`,
        params: { gameHash: HASH_PRIMARY },
        headers: { cookie: authCookie },
      }),
    )

    // Unauthenticated catalog lookup fails closed
    await expect(
      getCatalogHandler(createMockEvent({ params: { gameHash: HASH_PRIMARY } })),
    ).rejects.toMatchObject({ statusCode: 401 })

    const exactCatalog = await getCatalogHandler(
      createMockEvent({
        url: `/api/catalog/${HASH_PRIMARY}`,
        params: { gameHash: HASH_PRIMARY },
        headers: { cookie: authCookie },
      }),
    )
    expect(exactCatalog.found).toBe(true)
    expect(exactCatalog.entry?.title).toBe('Super Metroid')
    expect(exactCatalog.entry?.coverUrl).toBe(savedCover)

    const aliasCatalog = await getCatalogHandler(
      createMockEvent({
        url: `/api/catalog/${HASH_ALIAS}`,
        params: { gameHash: HASH_ALIAS },
        headers: { cookie: authCookie },
      }),
    )
    expect(aliasCatalog.found).toBe(true)
    expect(aliasCatalog.entry?.gameHash).toBe(HASH_PRIMARY)
    expect(aliasCatalog.entry?.title).toBe('Super Metroid')
  })

  it('rejects redirects from allowlisted hosts to non-allowlisted hosts', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: 'https://169.254.169.254/latest/meta-data/' },
      }),
    )

    const res = await putLibraryHandler(
      createMockEvent({
        method: 'PUT',
        url: '/api/library',
        headers: { cookie: authCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
          games: [
            {
              gameHash: HASH_PRIMARY,
              title: 'Redirect Test',
              systemId: 'gba',
              fileName: 'redir.gba',
              sizeBytes: 1024,
              coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/redir.jpg',
              metadataValidated: true,
              favorite: false,
              addedAt: '2027-01-01T10:00:00.000Z',
              lastPlayedAt: null,
              playTimeSeconds: 0,
              updatedAt: '2027-01-02T09:00:00.000Z',
            },
          ],
        }),
      }),
    )

    // Falls back gracefully to original HTTPS URL without following unsafe redirect
    expect(res.games[0]?.coverUrl).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big/redir.jpg',
    )
  })
})
