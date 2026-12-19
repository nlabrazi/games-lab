import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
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

describe('/api/game-info & Wikipedia lookup', () => {
  beforeEach(() => {
    clearGameInfoCache()
  })

  afterEach(() => {
    clearGameInfoCache()
    vi.restoreAllMocks()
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

  it('fails gracefully when Wikipedia is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'))
    const res = await lookupGameInfo('Unknown Game', 'snes')
    expect(res).toEqual({ found: false, description: '' })
  })
})
