import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { lookupCatalogEntry } from '../../utils/game-catalog'
import { validateGameHash } from '../../utils/save-storage'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'Cache-Control', 'private, no-store')

  const gameHash = validateGameHash(getRouterParam(event, 'gameHash'))
  const entry = await lookupCatalogEntry(event, gameHash)

  return {
    found: Boolean(entry),
    entry,
  }
})
