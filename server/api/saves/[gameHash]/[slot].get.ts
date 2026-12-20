import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { readCloudSave, validateGameHash, validateSaveSlot } from '../../../utils/save-storage'
import { requireSyncAuth } from '../../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)

  const gameHash = validateGameHash(getRouterParam(event, 'gameHash'))
  const slot = validateSaveSlot(getRouterParam(event, 'slot'))

  const result = await readCloudSave(event, gameHash, slot)
  if (!result) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Aucune sauvegarde cloud pour ce slot',
    })
  }

  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'content-length', result.data.byteLength)
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-save-sha256', result.meta.sha256)
  setHeader(event, 'x-save-updated-at', result.meta.updatedAt)
  setHeader(event, 'x-save-encoding', result.meta.encoding)

  return result.data
})
