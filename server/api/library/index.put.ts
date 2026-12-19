import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import { upsertCloudLibraryEntries } from '../../utils/library-storage'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'Cache-Control', 'private, no-store')

  const body = await readBody<{ games?: unknown }>(event).catch(() => null)
  if (!body || !Array.isArray(body.games)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Champ "games" requis',
    })
  }

  const games = await upsertCloudLibraryEntries(event, body.games)
  return { games }
})
