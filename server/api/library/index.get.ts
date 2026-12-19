import { defineEventHandler, setHeader } from 'h3'
import { listCloudLibrary } from '../../utils/library-storage'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'Cache-Control', 'private, no-store')

  const games = await listCloudLibrary(event)
  return { games }
})
