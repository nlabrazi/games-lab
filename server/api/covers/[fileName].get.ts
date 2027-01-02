import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { readStoredCover, validateCoverFileName } from '../../utils/cover-storage'

export default defineEventHandler(async (event) => {
  const fileName = validateCoverFileName(getRouterParam(event, 'fileName'))
  const cover = await readStoredCover(event, fileName)

  if (!cover) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Jaquette introuvable',
    })
  }

  setHeader(event, 'content-type', cover.mime)
  setHeader(event, 'content-length', cover.data.byteLength)
  setHeader(event, 'cache-control', 'public, max-age=31536000, immutable')
  setHeader(event, 'x-content-type-options', 'nosniff')
  setHeader(event, 'cross-origin-resource-policy', 'same-origin')

  return cover.data
})
