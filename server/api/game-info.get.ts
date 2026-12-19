import { defineEventHandler, getQuery, setHeader } from 'h3'
import { lookupGameInfo } from '../utils/game-info'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const title = typeof query.title === 'string' ? query.title.trim() : ''
  const system = typeof query.system === 'string' ? query.system.trim() : undefined

  if (!title) {
    return { found: false, description: '' }
  }

  const info = await lookupGameInfo(title, system)
  if (info.found) {
    setHeader(event, 'cache-control', 'public, max-age=86400')
  } else {
    setHeader(event, 'cache-control', 'no-store')
  }

  return info
})
