import { defineEventHandler, getQuery, setHeader } from 'h3'
import { lookupGameInfo, searchGameCandidates } from '../utils/game-info'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const title = typeof query.title === 'string' ? query.title.trim() : ''
  const system = typeof query.system === 'string' ? query.system.trim() : undefined
  const mode = typeof query.mode === 'string' ? query.mode.trim() : 'lookup'
  const rawLimit = typeof query.limit === 'string' ? Number.parseInt(query.limit, 10) : 5
  const limit = Number.isFinite(rawLimit) ? rawLimit : 5

  if (!title) {
    if (mode === 'search') {
      return { found: false, provider: 'wikipedia', candidates: [] }
    }
    return { found: false, description: '' }
  }

  if (mode === 'search') {
    const search = await searchGameCandidates(title, system, limit, event)
    if (search.found) {
      setHeader(event, 'cache-control', 'public, max-age=86400')
    } else {
      setHeader(event, 'cache-control', 'no-store')
    }
    return search
  }

  const info = await lookupGameInfo(title, system, event)
  if (info.found) {
    setHeader(event, 'cache-control', 'public, max-age=86400')
  } else {
    setHeader(event, 'cache-control', 'no-store')
  }

  return info
})
