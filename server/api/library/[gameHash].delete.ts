import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { deleteCloudLibraryEntry } from '../../utils/library-storage'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'Cache-Control', 'private, no-store')

  const gameHash = getRouterParam(event, 'gameHash') ?? ''
  const deleted = await deleteCloudLibraryEntry(event, gameHash)
  return { deleted }
})
