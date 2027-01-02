import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import type { H3Event } from 'h3'
import { isSupportedSystemId, type SystemId } from '../../shared/utils/systems'
import { resolveSavesRoot } from './save-storage'

const WIKIMEDIA_USER_AGENT = 'GamesLab/3.0 (https://github.com/nlabrazi/games-lab)'
const TWITCH_OAUTH_URL = 'https://id.twitch.tv/oauth2/token'
const IGDB_GAMES_URL = 'https://api.igdb.com/v4/games'
const IGDB_IMAGE_ID_PATTERN = /^[a-z0-9_]+$/i

const CACHE_TTL_FOUND_MS = 180 * 24 * 60 * 60 * 1000 // 180 days (retro game metadata rarely changes)
const CACHE_TTL_MISS_MS = 6 * 60 * 60 * 1000 // 6 hours
const MAX_CACHE_ENTRIES = 1000
const REQUEST_TIMEOUT_MS = 5000
const DISK_CACHE_FILE_NAME = '.cache/game-info-v2.json'

const SYSTEM_KEYWORDS: Record<SystemId, string> = {
  gb: 'Game Boy',
  gbc: 'Game Boy Color',
  gba: 'Game Boy Advance',
  snes: 'Super Nintendo',
  nes: 'Nintendo Entertainment System',
  megadrive: 'Mega Drive',
  mastersystem: 'Master System',
  gamegear: 'Game Gear',
  sega32x: 'Sega 32X',
  ps1: 'PlayStation',
  pce: 'PC Engine',
  ngp: 'Neo Geo Pocket',
  wswan: 'WonderSwan',
  lynx: 'Atari Lynx',
  arcade: 'Arcade',
  amiga: 'Amiga',
  dos: 'MS-DOS',
}

// Verified IGDB API v4 platform IDs for all 17 supported systems
export const IGDB_PLATFORM_IDS: Record<SystemId, readonly number[]> = {
  gb: [33],
  gbc: [22, 33],
  gba: [24],
  snes: [19, 58],
  nes: [18, 99, 51],
  megadrive: [29],
  mastersystem: [64],
  gamegear: [35],
  sega32x: [30],
  ps1: [7],
  pce: [86, 128],
  ngp: [119, 124],
  wswan: [57, 123],
  lynx: [61],
  arcade: [52, 79, 80],
  amiga: [16],
  dos: [13],
}

export type MetadataSource = 'igdb' | 'wikipedia-fr' | 'wikipedia-en'

export interface GameCandidate {
  id: string
  title: string
  description: string
  coverUrl?: string
  releaseYear?: number
  genres?: string[]
  source: MetadataSource
}

export interface GameInfoResult {
  found: boolean
  description: string
  coverUrl?: string
  thumbnailUrl?: string
  releaseYear?: number
  genres?: string[]
  source?: MetadataSource
  matchedTitle?: string
  candidates?: GameCandidate[]
}

export interface GameSearchResult {
  found: boolean
  provider: 'igdb' | 'wikipedia'
  candidates: GameCandidate[]
}

interface CacheEntry {
  value: GameInfoResult
  expiresAt: number
}

interface DiskCachePayload {
  version: 2
  entries: Record<string, CacheEntry>
}

interface WikiApiPage {
  title?: string
  extract?: string
  index?: number
  thumbnail?: { source?: string }
}

interface WikiApiResponse {
  query?: {
    pages?: WikiApiPage[]
  }
}

interface IgdbGameRecord {
  id?: number
  name?: string
  summary?: string
  first_release_date?: number
  cover?: { image_id?: string }
  genres?: Array<{ name?: string }>
  platforms?: number[]
}

interface IgdbTokenState {
  accessToken: string
  expiresAt: number
  clientId: string
}

const infoCache = new Map<string, CacheEntry>()
const loadedDiskCachePaths = new Set<string>()
const diskCacheWriteLocks = new Map<string, Promise<void>>()
let igdbTokenState: IgdbTokenState | null = null
let igdbTokenInFlight: Promise<string | null> | null = null

const withDiskCacheLock = async <T>(cachePath: string, fn: () => Promise<T>): Promise<T> => {
  const previous = diskCacheWriteLocks.get(cachePath) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveLock) => {
    release = resolveLock
  })
  const chained = previous.then(() => current)
  diskCacheWriteLocks.set(cachePath, chained)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (diskCacheWriteLocks.get(cachePath) === chained) {
      diskCacheWriteLocks.delete(cachePath)
    }
  }
}

export const clearGameInfoCache = () => {
  infoCache.clear()
  loadedDiskCachePaths.clear()
  igdbTokenState = null
  igdbTokenInFlight = null
}

const normalizeForMatch = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const sanitizeApicalypseString = (value: string): string =>
  value
    .replace(/[\\";\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)

const cleanExtract = (raw: string, maxLength = 300): string => {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) return collapsed
  const cut = collapsed.slice(0, maxLength)
  const lastPeriod = cut.lastIndexOf('.')
  if (lastPeriod >= Math.floor(maxLength * 0.55)) {
    return cut.slice(0, lastPeriod + 1)
  }
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()}…`
}

const buildIgdbCoverUrl = (imageId?: string): string | undefined => {
  if (!imageId || !IGDB_IMAGE_ID_PATTERN.test(imageId)) return undefined
  return `https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg`
}

const extractReleaseYear = (unixSeconds?: number): number | undefined => {
  if (typeof unixSeconds !== 'number' || !Number.isFinite(unixSeconds)) return undefined
  const year = new Date(unixSeconds * 1000).getUTCFullYear()
  return year >= 1970 && year <= 2035 ? year : undefined
}

const getIgdbCredentials = (event?: H3Event): { clientId: string; clientSecret: string } | null => {
  const config = event ? useRuntimeConfig(event) : null
  const clientId = (
    process.env.NUXT_IGDB_CLIENT_ID ??
    (typeof config?.igdbClientId === 'string' ? config.igdbClientId : '')
  ).trim()
  const clientSecret = (
    process.env.NUXT_IGDB_CLIENT_SECRET ??
    (typeof config?.igdbClientSecret === 'string' ? config.igdbClientSecret : '')
  ).trim()

  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

const resolveDiskCachePath = (event?: H3Event): string | null => {
  if (!event) return null
  try {
    return resolve(resolveSavesRoot(event), DISK_CACHE_FILE_NAME)
  } catch {
    return null
  }
}

const hydrateDiskCacheOnce = async (cachePath: string | null): Promise<void> => {
  if (!cachePath || loadedDiskCachePaths.has(cachePath)) return
  loadedDiskCachePaths.add(cachePath)

  try {
    const raw = await readFile(cachePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<DiskCachePayload>
    if (parsed.version !== 2 || !parsed.entries || typeof parsed.entries !== 'object') return
    const now = Date.now()
    for (const [key, entry] of Object.entries(parsed.entries)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now &&
        entry.value &&
        typeof entry.value.found === 'boolean' &&
        !infoCache.has(key)
      ) {
        infoCache.set(key, entry)
      }
    }
  } catch {
    // Missing or unreadable cache file is benign
  }
}

const persistDiskCache = async (cachePath: string | null): Promise<void> => {
  if (!cachePath) return
  await withDiskCacheLock(cachePath, async () => {
    const now = Date.now()
    const entries: Record<string, CacheEntry> = {}
    for (const [key, entry] of infoCache.entries()) {
      if (entry.expiresAt > now) {
        entries[key] = entry
      }
    }

    const tmpPath = resolve(dirname(cachePath), `.game-info.${randomUUID()}.tmp`)
    try {
      await mkdir(dirname(cachePath), { recursive: true })
      await writeFile(tmpPath, JSON.stringify({ version: 2, entries } satisfies DiskCachePayload))
      await rename(tmpPath, cachePath)
    } catch {
      await rm(tmpPath, { force: true }).catch(() => undefined)
    }
  })
}

const fetchIgdbAccessToken = async (
  clientId: string,
  clientSecret: string,
  forceRefresh = false,
): Promise<string | null> => {
  const now = Date.now()
  if (
    !forceRefresh &&
    igdbTokenState &&
    igdbTokenState.clientId === clientId &&
    igdbTokenState.expiresAt > now + 5 * 60 * 1000
  ) {
    return igdbTokenState.accessToken
  }

  if (igdbTokenInFlight && !forceRefresh) {
    return igdbTokenInFlight
  }

  const requestPromise = (async () => {
    try {
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
      })
      const response = await fetch(TWITCH_OAUTH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (!response.ok) return null
      const data = (await response.json()) as { access_token?: string; expires_in?: number }
      if (!data.access_token) return null
      const ttlMs = Math.max(60, Number(data.expires_in ?? 3600)) * 1000
      igdbTokenState = {
        accessToken: data.access_token,
        expiresAt: Date.now() + ttlMs,
        clientId,
      }
      return data.access_token
    } catch {
      return null
    } finally {
      igdbTokenInFlight = null
    }
  })()

  igdbTokenInFlight = requestPromise
  return requestPromise
}

const scoreIgdbRecord = (
  record: IgdbGameRecord,
  queryTitle: string,
  platformIds?: readonly number[],
): number => {
  const name = record.name?.trim() ?? ''
  if (!name) return -100

  let score = 0
  const normQuery = normalizeForMatch(queryTitle)
  const normName = normalizeForMatch(name)

  if (normName === normQuery) {
    score += 70
  } else if (normName.startsWith(normQuery) || normQuery.startsWith(normName)) {
    score += 40
  } else {
    const tokens = normQuery.split(' ').filter((t) => t.length >= 2)
    if (tokens.length > 0) {
      const matched = tokens.filter((t) => normName.includes(t)).length
      score += Math.round((matched / tokens.length) * 35)
    }
  }

  if (platformIds && record.platforms?.some((id) => platformIds.includes(id))) {
    score += 35
  }
  if (record.cover?.image_id) {
    score += 20
  }
  if (record.summary && record.summary.trim().length > 20) {
    score += 10
  }

  return score
}

const runIgdbGamesQuery = async (
  clientId: string,
  clientSecret: string,
  body: string,
): Promise<IgdbGameRecord[] | null> => {
  let token = await fetchIgdbAccessToken(clientId, clientSecret)
  if (!token) return null

  const execute = (bearer: string) =>
    fetch(IGDB_GAMES_URL, {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain',
      },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

  let response = await execute(token)
  if (response.status === 401) {
    token = await fetchIgdbAccessToken(clientId, clientSecret, true)
    if (!token) return null
    response = await execute(token)
  }

  if (!response.ok) return null
  const data = (await response.json()) as unknown
  return Array.isArray(data) ? (data as IgdbGameRecord[]) : null
}

const queryIgdbCandidates = async (
  title: string,
  systemId: SystemId | undefined,
  credentials: { clientId: string; clientSecret: string },
  limit = 5,
): Promise<GameCandidate[]> => {
  const safeTitle = sanitizeApicalypseString(title)
  if (!safeTitle) return []

  const platformIds = systemId ? IGDB_PLATFORM_IDS[systemId] : undefined
  const fields = 'fields name, summary, first_release_date, cover.image_id, genres.name, platforms;'

  let records: IgdbGameRecord[] | null = null
  if (platformIds && platformIds.length > 0) {
    const queryWithPlatform = `search "${safeTitle}"; ${fields} where platforms = (${platformIds.join(',')}); limit ${Math.max(limit, 8)};`
    records = await runIgdbGamesQuery(
      credentials.clientId,
      credentials.clientSecret,
      queryWithPlatform,
    )
  }

  // Fallback to unfiltered IGDB search if platform filter returned no match
  if (!records || records.length === 0) {
    const fallbackQuery = `search "${safeTitle}"; ${fields} limit ${Math.max(limit, 8)};`
    records = await runIgdbGamesQuery(credentials.clientId, credentials.clientSecret, fallbackQuery)
  }

  if (!records || records.length === 0) return []

  const scored = records
    .map((record) => ({
      record,
      score: scoreIgdbRecord(record, title, platformIds),
    }))
    .filter((item) => item.score > 0 && Boolean(item.record.name))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

  return scored.map(({ record }) => {
    const coverUrl = buildIgdbCoverUrl(record.cover?.image_id)
    const genres = (record.genres ?? [])
      .map((g) => g.name?.trim())
      .filter((name): name is string => Boolean(name))
      .slice(0, 3)

    return {
      id: `igdb:${record.id ?? normalizeForMatch(record.name ?? title)}`,
      title: (record.name ?? title).trim(),
      description: record.summary ? cleanExtract(record.summary, 300) : '',
      coverUrl,
      releaseYear: extractReleaseYear(record.first_release_date),
      genres: genres.length > 0 ? genres : undefined,
      source: 'igdb',
    }
  })
}

const isDisambiguation = (title: string, extract: string): boolean => {
  const lowerTitle = title.toLowerCase()
  const lowerExtract = extract.toLowerCase()
  return (
    lowerTitle.includes('(homonymie)') ||
    lowerTitle.includes('(disambiguation)') ||
    lowerExtract.includes('peut désigner') ||
    lowerExtract.includes('may refer to:')
  )
}

const scoreWikiPage = (page: WikiApiPage, queryTitle: string, systemName?: string): number => {
  const title = page.title ?? ''
  const extract = page.extract ?? ''
  if (!extract || extract.length < 30 || isDisambiguation(title, extract)) {
    return -100
  }

  let score = 0
  const normQuery = normalizeForMatch(queryTitle)
  const normPageTitle = normalizeForMatch(title)
  const normExtract = normalizeForMatch(extract)

  if (
    normExtract.includes('jeu video') ||
    normExtract.includes('video game') ||
    normPageTitle.includes('jeu video') ||
    normPageTitle.includes('video game')
  ) {
    score += 45
  }
  if (
    normExtract.includes('developpe par') ||
    normExtract.includes('developed by') ||
    normExtract.includes('edite par') ||
    normExtract.includes('published by')
  ) {
    score += 20
  }

  if (systemName && normExtract.includes(normalizeForMatch(systemName))) {
    score += 25
  }

  const queryTokens = normQuery.split(' ').filter((token) => token.length >= 2)
  if (queryTokens.length > 0) {
    const matchedInTitle = queryTokens.filter((token) => normPageTitle.includes(token)).length
    const ratio = matchedInTitle / queryTokens.length
    score += Math.round(ratio * 40)
    if (matchedInTitle === 0) {
      score -= 40
    }
  }

  if (typeof page.index === 'number') {
    score += Math.max(0, 6 - page.index)
  }

  return score
}

const queryWikipediaCandidates = async (
  lang: 'fr' | 'en',
  title: string,
  systemName?: string,
  limit = 5,
): Promise<GameCandidate[]> => {
  const gameHint = lang === 'fr' ? 'jeu vidéo' : 'video game'
  const searchQuery = systemName ? `${title} ${systemName} ${gameHint}` : `${title} ${gameHint}`
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: searchQuery,
    gsrlimit: String(Math.max(limit, 5)),
    prop: 'extracts|pageimages',
    exintro: '1',
    explaintext: '1',
    exsentences: '2',
    pithumbsize: '400',
    format: 'json',
    formatversion: '2',
  })

  const url = `https://${lang}.wikipedia.org/w/api.php?${params.toString()}`
  const response = await fetch(url, {
    headers: {
      'User-Agent': WIKIMEDIA_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  if (!response.ok) return []
  const data = (await response.json()) as WikiApiResponse
  const pages = data.query?.pages ?? []
  if (pages.length === 0) return []

  const source: MetadataSource = lang === 'fr' ? 'wikipedia-fr' : 'wikipedia-en'

  return pages
    .map((page) => ({
      page,
      score: scoreWikiPage(page, title, systemName),
    }))
    .filter(({ page, score }) => score > 35 && Boolean(page.extract) && Boolean(page.title))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ page }) => ({
      id: `${source}:${page.title}`,
      title: page.title ?? title,
      description: cleanExtract(page.extract ?? '', 260),
      coverUrl: page.thumbnail?.source,
      source,
    }))
}

const candidateToGameInfo = (best: GameCandidate, candidates: GameCandidate[]): GameInfoResult => ({
  found: true,
  description: best.description,
  coverUrl: best.coverUrl,
  thumbnailUrl: best.coverUrl,
  releaseYear: best.releaseYear,
  genres: best.genres,
  source: best.source,
  matchedTitle: best.title,
  candidates,
})

const storeInCache = async (
  cacheKey: string,
  result: GameInfoResult,
  cachePath: string | null,
): Promise<void> => {
  if (infoCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = infoCache.keys().next().value
    if (oldestKey) infoCache.delete(oldestKey)
  }
  const ttl = result.found ? CACHE_TTL_FOUND_MS : CACHE_TTL_MISS_MS
  infoCache.set(cacheKey, { value: result, expiresAt: Date.now() + ttl })
  await persistDiskCache(cachePath)
}

export const lookupGameInfo = async (
  rawTitle: string,
  systemId?: string,
  event?: H3Event,
): Promise<GameInfoResult> => {
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!title) {
    return { found: false, description: '' }
  }

  const validSystem = isSupportedSystemId(systemId) ? systemId : undefined
  const systemName = validSystem ? SYSTEM_KEYWORDS[validSystem] : undefined
  const igdbCreds = getIgdbCredentials(event)
  const providerTag = igdbCreds ? 'igdb' : 'wiki'
  const cacheKey = `${providerTag}::${normalizeForMatch(title)}::${validSystem ?? ''}`
  const cachePath = resolveDiskCachePath(event)

  await hydrateDiskCacheOnce(cachePath)

  const cached = infoCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value
  }

  let result: GameInfoResult = { found: false, description: '' }

  try {
    if (igdbCreds) {
      const igdbCandidates = await queryIgdbCandidates(title, validSystem, igdbCreds, 5)
      const best = igdbCandidates[0]
      if (best) {
        result = candidateToGameInfo(best, igdbCandidates)
      }
    }

    if (!result.found) {
      const frCandidates = await queryWikipediaCandidates('fr', title, systemName, 5)
      if (frCandidates[0]) {
        result = candidateToGameInfo(frCandidates[0], frCandidates)
      } else {
        const enCandidates = await queryWikipediaCandidates('en', title, systemName, 5)
        if (enCandidates[0]) {
          result = candidateToGameInfo(enCandidates[0], enCandidates)
        }
      }
    }
  } catch {
    return { found: false, description: '' }
  }

  await storeInCache(cacheKey, result, cachePath)
  return result
}

export const searchGameCandidates = async (
  rawTitle: string,
  systemId?: string,
  limit = 5,
  event?: H3Event,
): Promise<GameSearchResult> => {
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 120)
  const cappedLimit = Math.min(Math.max(Math.round(limit), 1), 8)
  const igdbCreds = getIgdbCredentials(event)

  if (!title) {
    return { found: false, provider: igdbCreds ? 'igdb' : 'wikipedia', candidates: [] }
  }

  const info = await lookupGameInfo(title, systemId, event)
  const candidates = (info.candidates ?? []).slice(0, cappedLimit)
  return {
    found: candidates.length > 0,
    provider: candidates[0]?.source === 'igdb' ? 'igdb' : 'wikipedia',
    candidates,
  }
}
