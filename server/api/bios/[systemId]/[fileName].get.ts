import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import {
  readServerBiosBinary,
  validateBiosFileName,
  validateBiosSystemId,
} from '../../../utils/bios-catalog'
import { requireSyncAuth } from '../../../utils/sync-auth'

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)

  const systemId = validateBiosSystemId(getRouterParam(event, 'systemId'))
  const fileName = validateBiosFileName(getRouterParam(event, 'fileName'))

  const result = await readServerBiosBinary(event, systemId, fileName)
  if (!result) {
    throw createError({
      statusCode: 404,
      statusMessage: 'BIOS introuvable pour ce systeme',
    })
  }

  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'content-length', result.data.byteLength)
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-content-type-options', 'nosniff')
  setHeader(event, 'x-bios-md5', result.meta.md5)
  setHeader(event, 'x-bios-transformed', result.meta.transformed)

  return result.data
})
