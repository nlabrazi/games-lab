import { defineEventHandler, getRouterParam, setHeader } from 'h3'
import { listServerBiosForSystem, validateBiosSystemId } from '../../utils/bios-catalog'
import { requireSyncAuth } from '../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)

  const systemId = validateBiosSystemId(getRouterParam(event, 'systemId'))
  const files = await listServerBiosForSystem(event, systemId)

  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-content-type-options', 'nosniff')

  return {
    systemId,
    files,
  }
})
