import { defineEventHandler, getQuery, setHeader } from 'h3'
import { listAllCloudSaves, listGameCloudSaves } from '../../utils/save-storage'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'cache-control', 'no-store')

  const query = getQuery(event)
  const gameHash = typeof query.gameHash === 'string' ? query.gameHash : undefined

  const saves = gameHash
    ? await listGameCloudSaves(event, gameHash)
    : await listAllCloudSaves(event)

  return { saves }
})
