import {
  createError,
  defineEventHandler,
  getRequestHeader,
  getRouterParam,
  readRawBody,
  setHeader,
} from 'h3'
import {
  type SaveEncoding,
  validateGameHash,
  validateSaveSlot,
  writeCloudSave,
} from '../../../utils/save-storage'
import { requireSyncAuth } from '../../../utils/sync-auth'

const decodeOptionalHeader = (value: string | undefined): string | undefined => {
  if (!value) return undefined
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export default defineEventHandler(async (event) => {
  requireSyncAuth(event)
  setHeader(event, 'cache-control', 'no-store')

  const gameHash = validateGameHash(getRouterParam(event, 'gameHash'))
  const slot = validateSaveSlot(getRouterParam(event, 'slot'))

  const rawBody = await readRawBody(event, false)
  if (!rawBody || rawBody.byteLength === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Donnees de sauvegarde vides',
    })
  }

  const rawEncoding = getRequestHeader(event, 'x-save-encoding')
  const encoding: SaveEncoding = rawEncoding === 'gzip' ? 'gzip' : 'raw'
  const gameTitle = decodeOptionalHeader(getRequestHeader(event, 'x-game-title'))
  const systemId = decodeOptionalHeader(getRequestHeader(event, 'x-system-id'))
  const expectedSha256 = getRequestHeader(event, 'x-expected-sha256')

  const meta = await writeCloudSave(event, gameHash, slot, rawBody, {
    encoding,
    gameTitle,
    systemId,
    expectedSha256,
  })

  return {
    success: true,
    save: meta,
  }
})
