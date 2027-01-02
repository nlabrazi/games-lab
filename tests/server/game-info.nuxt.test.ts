import { mkdtemp, rm } from 'node:fs/promises'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import gameInfoHandler from '../../server/api/game-info.get'
import { clearGameInfoCache, lookupGameInfo } from '../../server/utils/game-info'

const createMockEvent = (url: string) => {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
  req.url = url
  const res = new ServerResponse(req)
  return createEvent(req, res)
}

describe('/api/game-info — IGDB v4, Disk Cache & Wikipedia Fallback', () => {
  let tempDir = ''
  const savedEnv = {
    savesDir: process.env.NUXT_SAVES_DIR,
    igdbId: process.env.NUXT_IGDB_CLIENT_ID,
    igdbSecret: process.env.NUXT_IGDB_CLIENT_SECRET,
  }

  beforeEach(async () => {
    clearGameInfoCache()
    tempDir = await mkdtemp(join(tmpdir(), 'games-lab-info-'))
    process.env.NUXT_SAVES_DIR = tempDir
    delete process.env.NUXT_IGDB_CLIENT_ID
    delete process.env.NUXT_IGDB_CLIENT_SECRET
  })

  afterEach(async () => {
    clearGameInfoCache()
    vi.restoreAllMocks()
    if (savedEnv.savesDir === undefined) delete process.env.NUXT_SAVES_DIR
    else process.env.NUXT_SAVES_DIR = savedEnv.savesDir
    if (savedEnv.igdbId === undefined) delete process.env.NUXT_IGDB_CLIENT_ID
    else process.env.NUXT_IGDB_CLIENT_ID = savedEnv.igdbId
    if (savedEnv.igdbSecret === undefined) delete process.env.NUXT_IGDB_CLIENT_SECRET
    else process.env.NUXT_IGDB_CLIENT_SECRET = savedEnv.igdbSecret
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    }
  })

  it('picks the best video game summary in French and skips disambiguation pages', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          query: {
            pages: [
              {
                index: 1,
                title: 'Metroid (homonymie)',
                extract: 'Metroid peut désigner plusieurs sujets.',
              },
              {
                index: 2,
                title: 'Metroid Fusion',
                extract:
                  "Metroid Fusion est un jeu vidéo d'action-aventure développé par Nintendo R&D1 et édité par Nintendo sur Game Boy Advance en 2002.",
                thumbnail: { source: 'https://upload.wikimedia.org/metroid-fusion.jpg' },
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const event = createMockEvent('/api/game-info?title=Metroid+Fusion&system=gba')
    const res = await gameInfoHandler(event)

    expect(res.found).toBe(true)
    if (!('description' in res)) return
    expect(res.source).toBe('wikipedia-fr')
    expect(res.description).toContain('jeu vidéo')
    expect(res.description).toContain('Game Boy Advance')
    expect(res.thumbnailUrl).toBe('https://upload.wikimedia.org/metroid-fusion.jpg')
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Second lookup hits in-memory cache
    const cached = await lookupGameInfo('Metroid Fusion', 'gba')
    expect(cached.found).toBe(true)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('falls back to English Wikipedia when French returns no video game match', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ query: { pages: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            query: {
              pages: [
                {
                  index: 1,
                  title: 'Golden Sun',
                  extract:
                    'Golden Sun is a 2001 role-playing video game developed by Camelot Software Planning and published by Nintendo for the Game Boy Advance.',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    const res = await lookupGameInfo('Golden Sun', 'gba')
    expect(res.found).toBe(true)
    expect(res.source).toBe('wikipedia-en')
    expect(res.description).toContain('role-playing video game')
  })

  it('queries IGDB v4 with Twitch OAuth, returns HD cover + candidates, and persists disk cache', async () => {
    process.env.NUXT_IGDB_CLIENT_ID = 'twitch-client-id'
    process.env.NUXT_IGDB_CLIENT_SECRET = 'twitch-client-secret'

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('id.twitch.tv/oauth2/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'mock-igdb-token',
            expires_in: 3600,
            token_type: 'bearer',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('api.igdb.com/v4/games')) {
        // Verify Apicalypse query sanitizes injected quotes/semicolons and filters DOS platform 13
        const body = String(init?.body ?? '')
        expect(body).toContain('where platforms = (13);')
        expect(body).not.toContain('"; drop')
        return new Response(
          JSON.stringify([
            {
              id: 2954,
              name: 'Lands of Lore: The Throne of Chaos',
              summary: 'Classic Westwood dungeon crawler RPG released for MS-DOS.',
              first_release_date: 749433600, // 1993-10-01
              cover: { image_id: 'co1lol' },
              genres: [{ name: 'Role-playing (RPG)' }, { name: 'Adventure' }],
              platforms: [13],
            },
            {
              id: 2955,
              name: 'Lands of Lore: Guardians of Destiny',
              summary: 'Sequel to The Throne of Chaos.',
              first_release_date: 875664000, // 1997-10-01
              cover: { image_id: 'co2lol' },
              genres: [{ name: 'Role-playing (RPG)' }],
              platforms: [13],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })

    // First call via search mode populates both RAM and disk cache
    const searchEvent = createMockEvent(
      '/api/game-info?title=Lands+of+Lore&system=dos&mode=search&limit=5',
    )
    const searchRes = await gameInfoHandler(searchEvent)
    expect(searchRes.found).toBe(true)
    if (!('candidates' in searchRes) || !('provider' in searchRes)) return
    expect(searchRes.provider).toBe('igdb')
    expect(searchRes.candidates).toHaveLength(2)
    expect(searchRes.candidates[0]).toMatchObject({
      title: 'Lands of Lore: The Throne of Chaos',
      coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1lol.jpg',
      releaseYear: 1993,
      genres: ['Role-playing (RPG)', 'Adventure'],
      source: 'igdb',
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2) // 1 OAuth + 1 IGDB query

    // Clear in-memory cache -> next lookup must hydrate from persistent disk cache with 0 fetches
    clearGameInfoCache()
    const diskEvent = createMockEvent('/api/game-info?title=Lands+of+Lore&system=dos')
    const hydrated = await gameInfoHandler(diskEvent)
    expect(hydrated.found).toBe(true)
    if (!('coverUrl' in hydrated)) return
    expect(hydrated.coverUrl).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big/co1lol.jpg',
    )
    expect(hydrated.releaseYear).toBe(1993)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it('falls back to Wikipedia cleanly when IGDB returns empty results', async () => {
    process.env.NUXT_IGDB_CLIENT_ID = 'twitch-client-id'
    process.env.NUXT_IGDB_CLIENT_SECRET = 'twitch-client-secret'

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('id.twitch.tv/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('api.igdb.com/v4/games')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: [
              {
                index: 1,
                title: 'Turrican II',
                extract:
                  "Turrican II est un jeu vidéo d'action développé par Factor 5 sur Amiga en 1991.",
                thumbnail: { source: 'https://upload.wikimedia.org/turrican2.jpg' },
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const event = createMockEvent('/api/game-info?title=Turrican+II&system=amiga')
    const res = await gameInfoHandler(event)
    expect(res.found).toBe(true)
    if (!('source' in res)) return
    expect(res.source).toBe('wikipedia-fr')
  })

  it('fails gracefully when metadata providers are unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))
    const res = await lookupGameInfo('Unknown Game', 'snes')
    expect(res).toEqual({ found: false, description: '' })
  })
})
