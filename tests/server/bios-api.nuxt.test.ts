import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import getBiosFileHandler from '../../server/api/bios/[systemId]/[fileName].get'
import listSystemBiosHandler from '../../server/api/bios/[systemId].get'
import {
  clearBiosCatalogCache,
  listServerBiosForSystem,
  readServerBiosBinary,
} from '../../server/utils/bios-catalog'
import { createSessionToken, SYNC_COOKIE_NAME } from '../../server/utils/sync-auth'
import { computeMd5Hex } from '../../shared/utils/bios-normalizer'

const createMockEvent = (
  options: { url?: string; headers?: Record<string, string>; params?: Record<string, string> } = {},
) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = 'GET'
  req.url = options.url ?? '/'
  req.headers = { ...options.headers }
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  if (options.params) {
    event.context.params = options.params
  }
  return event
}

describe('/api/bios private server BIOS endpoints', () => {
  let tempDir = ''
  let authCookie = ''
  const originalEnv = { ...process.env }

  beforeEach(async () => {
    clearBiosCatalogCache()
    tempDir = await mkdtemp(join(tmpdir(), 'games-lab-bios-'))
    process.env.NUXT_SYNC_PASSWORD = 'strong-bios-test-password'
    process.env.NUXT_BIOS_DIR = tempDir
    const token = createSessionToken(createMockEvent())
    authCookie = `${SYNC_COOKIE_NAME}=${token}`
  })

  afterEach(async () => {
    clearBiosCatalogCache()
    process.env = { ...originalEnv }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  })

  it('fails closed when unauthenticated (401) or unconfigured (503)', async () => {
    await expect(
      listSystemBiosHandler(
        createMockEvent({
          url: '/api/bios/amiga',
          params: { systemId: 'amiga' },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 401 })

    await expect(
      getBiosFileHandler(
        createMockEvent({
          url: '/api/bios/amiga/kick34005.A500',
          params: { systemId: 'amiga', fileName: 'kick34005.A500' },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 401 })

    delete process.env.NUXT_SYNC_PASSWORD
    await expect(
      listSystemBiosHandler(
        createMockEvent({
          url: '/api/bios/amiga',
          params: { systemId: 'amiga' },
          headers: { cookie: authCookie },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 503 })
  })

  it('validates systemId and fileName strictly and blocks path traversal or unrecognized files', async () => {
    await writeFile(join(tempDir, 'secret.txt'), 'TOP-SECRET')
    await mkdir(join(tempDir, 'MAME BIOS'), { recursive: true })
    const fakeNeoGeoZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0xde, 0xad])
    await writeFile(join(tempDir, 'MAME BIOS', 'neogeo.zip'), fakeNeoGeoZip)

    // Invalid systemId -> 400
    await expect(
      listSystemBiosHandler(
        createMockEvent({
          url: '/api/bios/ps99',
          params: { systemId: 'ps99' },
          headers: { cookie: authCookie },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Traversal fileName -> 400
    await expect(
      getBiosFileHandler(
        createMockEvent({
          url: '/api/bios/arcade/..%2Fsecret.txt',
          params: { systemId: 'arcade', fileName: '../secret.txt' },
          headers: { cookie: authCookie },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Unrecognized non-BIOS file -> 404 (never exposed!)
    await expect(
      getBiosFileHandler(
        createMockEvent({
          url: '/api/bios/arcade/secret.txt',
          params: { systemId: 'arcade', fileName: 'secret.txt' },
          headers: { cookie: authCookie },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 404 })

    // Allowed arcade ZIP BIOS is listed and downloaded with private, no-store headers
    const listEvent = createMockEvent({
      url: '/api/bios/arcade',
      params: { systemId: 'arcade' },
      headers: { cookie: authCookie },
    })
    const listed = await listSystemBiosHandler(listEvent)
    expect(listed.systemId).toBe('arcade')
    expect(listed.files).toHaveLength(1)
    expect(listed.files[0]?.fileName).toBe('neogeo.zip')
    expect(listEvent.node.res.getHeader('cache-control')).toBe('private, no-store')

    const downloadEvent = createMockEvent({
      url: '/api/bios/arcade/neogeo.zip',
      params: { systemId: 'arcade', fileName: 'neogeo.zip' },
      headers: { cookie: authCookie },
    })
    const binary = await getBiosFileHandler(downloadEvent)
    expect(Array.from(binary)).toEqual(Array.from(fakeNeoGeoZip))
    expect(downloadEvent.node.res.getHeader('cache-control')).toBe('private, no-store')
    expect(downloadEvent.node.res.getHeader('x-content-type-options')).toBe('nosniff')
  })

  it('de-doubles mirrored 512 KB Amiga Kickstarts into canonical 256 KB payloads via catalog scan', async () => {
    const kick256k = new Uint8Array(262_144)
    for (let i = 0; i < kick256k.length; i++) kick256k[i] = (i * 17 + 3) & 0xff
    const doubled = new Uint8Array(524_288)
    doubled.set(kick256k, 0)
    doubled.set(kick256k, 262_144)

    await mkdir(join(tempDir, 'Amiga BIOS'), { recursive: true })
    await writeFile(join(tempDir, 'Amiga BIOS', 'Kickstart 1.3.rom'), doubled)

    const syntheticSigs = [
      {
        systemId: 'amiga' as const,
        canonicalFileName: 'kick34005.A500',
        label: 'Kickstart 1.3 (Amiga 500)',
        md5: computeMd5Hex(kick256k),
        expectedSizeBytes: 262_144,
      },
    ]

    const event = createMockEvent({ headers: { cookie: authCookie } })
    const listed = await listServerBiosForSystem(event, 'amiga', syntheticSigs)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.fileName).toBe('kick34005.A500')
    expect(listed[0]?.sizeBytes).toBe(262_144)
    expect(listed[0]?.transformed).toBe('dedoubled-256k')

    const loaded = await readServerBiosBinary(event, 'amiga', 'kick34005.A500', syntheticSigs)
    expect(loaded?.data.byteLength).toBe(262_144)
    expect(loaded?.meta.transformed).toBe('dedoubled-256k')
    expect(computeMd5Hex(loaded?.data ?? new Uint8Array())).toBe(computeMd5Hex(kick256k))
  })
})
