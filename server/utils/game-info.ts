import { isSupportedSystemId, type SystemId } from '../../shared/utils/systems'

const WIKIMEDIA_USER_AGENT = 'GamesLab/2.0 (https://github.com/nlabrazi/games-lab)'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 250
const REQUEST_TIMEOUT_MS = 4500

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

export interface GameInfoResult {
  found: boolean
  description: string
  thumbnailUrl?: string
  source?: 'wikipedia-fr' | 'wikipedia-en'
  matchedTitle?: string
}

interface CacheEntry {
  value: GameInfoResult
  expiresAt: number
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

const infoCache = new Map<string, CacheEntry>()

export const clearGameInfoCache = () => {
  infoCache.clear()
}

const normalizeForMatch = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const cleanExtract = (raw: string, maxLength = 260): string => {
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

  // Video game indicators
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

  // Title overlap
  const queryTokens = normQuery.split(' ').filter((token) => token.length >= 2)
  if (queryTokens.length > 0) {
    const matchedInTitle = queryTokens.filter((token) => normPageTitle.includes(token)).length
    const ratio = matchedInTitle / queryTokens.length
    score += Math.round(ratio * 40)
    if (matchedInTitle === 0) {
      score -= 40
    }
  }

  // Slight preference for higher search rank
  if (typeof page.index === 'number') {
    score += Math.max(0, 6 - page.index)
  }

  return score
}

const queryWikipedia = async (
  lang: 'fr' | 'en',
  title: string,
  systemName?: string,
): Promise<GameInfoResult | null> => {
  const gameHint = lang === 'fr' ? 'jeu vidéo' : 'video game'
  const searchQuery = systemName ? `${title} ${systemName} ${gameHint}` : `${title} ${gameHint}`
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: searchQuery,
    gsrlimit: '5',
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

  if (!response.ok) return null
  const data = (await response.json()) as WikiApiResponse
  const pages = data.query?.pages ?? []
  if (pages.length === 0) return null

  let bestPage: WikiApiPage | null = null
  let bestScore = 35 // Minimum score threshold to avoid irrelevant matches

  for (const page of pages) {
    const score = scoreWikiPage(page, title, systemName)
    if (score > bestScore) {
      bestScore = score
      bestPage = page
    }
  }

  if (!bestPage?.extract) return null

  return {
    found: true,
    description: cleanExtract(bestPage.extract),
    thumbnailUrl: bestPage.thumbnail?.source,
    source: lang === 'fr' ? 'wikipedia-fr' : 'wikipedia-en',
    matchedTitle: bestPage.title,
  }
}

export const lookupGameInfo = async (
  rawTitle: string,
  systemId?: string,
): Promise<GameInfoResult> => {
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!title) {
    return { found: false, description: '' }
  }

  const systemName = isSupportedSystemId(systemId) ? SYSTEM_KEYWORDS[systemId] : undefined
  const cacheKey = `${normalizeForMatch(title)}::${systemId ?? ''}`
  const now = Date.now()

  const cached = infoCache.get(cacheKey)
  if (cached && cached.expiresAt > now) {
    return cached.value
  }

  let result: GameInfoResult = { found: false, description: '' }

  try {
    const frResult = await queryWikipedia('fr', title, systemName)
    if (frResult) {
      result = frResult
    } else {
      const enResult = await queryWikipedia('en', title, systemName)
      if (enResult) {
        result = enResult
      }
    }
  } catch {
    return { found: false, description: '' }
  }

  if (infoCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = infoCache.keys().next().value
    if (oldestKey) infoCache.delete(oldestKey)
  }
  infoCache.set(cacheKey, { value: result, expiresAt: now + CACHE_TTL_MS })

  return result
}
