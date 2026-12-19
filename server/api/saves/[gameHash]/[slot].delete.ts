import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { deleteCloudSave, validateGameHash, validateSaveSlot } from '../../../utils/save-storage'
import { requireSyncAuth } from '../../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'cache-control', 'no-store')

  const gameHash = validateGameHash(getRouterParam(event, 'gameHash'))
  const slot = validateSaveSlot(getRouterParam(event, 'slot'))

  const deleted = await deleteCloudSave(event, gameHash, slot)
  return { deleted }
})
