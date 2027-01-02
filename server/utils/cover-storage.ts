import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { createError, type H3Event } from 'h3'
import { resolveSavesRoot } from './save-storage'

const COVERS_DIR_NAME = 'covers'
export const COVER_API_PREFIX = '/api/covers/'
export const COVER_FILE_NAME_PATTERN = /^[a-f0-9]{32}\.(?:jpg|png|webp|gif)$/
export const MAX_COVER_BYTES = 512 * 1024 // 512 KiB
export const MAX_COVER_DATA_URL_LENGTH = 720_000 // ~512 KiB base64 + data URI header

const REMOTE_FETCH_TIMEOUT_MS = 6_000
const MAX_REMOTE_REDIRECTS = 2
const REMOTE_USER_AGENT = 'GamesLab/3.1 (https://github.com/nlabrazi/games-lab)'

const ALLOWED_REMOTE_COVER_HOSTS = new Set([
  'images.igdb.com',
  'thumbnails.libretro.com',
  'upload.wikimedia.org',
])

const DATA_URL_IMAGE_PATTERN = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i

export type CoverExtension = 'jpg' | 'png' | 'webp' | 'gif'

interface DetectedCoverFormat {
  ext: CoverExtension
  mime: string
}

const MIME_BY_EXT: Record<CoverExtension, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
}

const remoteCoverUrlCache = new Map<string, string>()
const inFlightRemoteDownloads = new Map<string, Promise<string | null>>()

export const clearCoverStorageCaches = () => {
  remoteCoverUrlCache.clear()
  inFlightRemoteDownloads.clear()
}

export const isLocalCoverUrl = (value: string | undefined): boolean => {
  if (!value?.startsWith(COVER_API_PREFIX)) return false
  const fileName = value.slice(COVER_API_PREFIX.length)
  return COVER_FILE_NAME_PATTERN.test(fileName)
}

export const validateCoverFileName = (fileName: string | undefined): string => {
  const clean = fileName?.trim() ?? ''
  if (!clean || clean.includes('\0') || !COVER_FILE_NAME_PATTERN.test(clean)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nom de jaquette invalide',
    })
  }
  return clean
}

export const getMimeForCoverFile = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.')
  const ext = (dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '') as CoverExtension
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

export const detectCoverFormat = (bytes: Uint8Array): DetectedCoverFormat | null => {
  if (bytes.byteLength < 12) return null

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' }
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' }
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { ext: 'gif', mime: 'image/gif' }
  }

  return null
}

const resolveCoversDir = (event: H3Event): string =>
  resolve(resolveSavesRoot(event), COVERS_DIR_NAME)

const assertWithinCoversDir = (coversDir: string, targetPath: string): string => {
  if (!targetPath.startsWith(`${coversDir}${sep}`)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Chemin de jaquette invalide',
    })
  }
  return targetPath
}

export const isAllowedRemoteCoverUrl = (rawUrl: string): URL | null => {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return null
    if (parsed.username || parsed.password || parsed.port) return null
    if (!ALLOWED_REMOTE_COVER_HOSTS.has(parsed.hostname.toLowerCase())) return null
    return parsed
  } catch {
    return null
  }
}

export const persistCoverBytes = async (
  event: H3Event,
  bytes: Uint8Array,
): Promise<string | null> => {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_COVER_BYTES) return null

  const format = detectCoverFormat(bytes)
  if (!format) return null

  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 32)
  const fileName = `${digest}.${format.ext}`
  const coversDir = resolveCoversDir(event)
  const targetPath = assertWithinCoversDir(coversDir, resolve(coversDir, fileName))

  // Content-addressed: skip redundant writes if identical cover already exists on disk
  const existing = await stat(targetPath).catch(() => null)
  if (existing?.isFile() && existing.size === bytes.byteLength) {
    return `${COVER_API_PREFIX}${fileName}`
  }

  await mkdir(dirname(targetPath), { recursive: true })
  const tmpPath = assertWithinCoversDir(
    coversDir,
    resolve(coversDir, `.${fileName}.${randomUUID()}.tmp`),
  )
  try {
    await writeFile(tmpPath, bytes)
    await rename(tmpPath, targetPath)
    return `${COVER_API_PREFIX}${fileName}`
  } catch {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    return null
  }
}

export const persistDataUrlCover = async (
  event: H3Event,
  dataUrl: string,
): Promise<string | null> => {
  const trimmed = dataUrl.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_COVER_DATA_URL_LENGTH) return null

  const match = DATA_URL_IMAGE_PATTERN.exec(trimmed)
  if (!match?.[1]) return null

  const base64Body = match[1].replace(/\s+/g, '')
  if (!base64Body) return null

  const decoded = Buffer.from(base64Body, 'base64')
  if (decoded.byteLength === 0 || decoded.byteLength > MAX_COVER_BYTES) return null

  return persistCoverBytes(event, decoded)
}

const readBoundedResponseBytes = async (
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | null> => {
  const declaredLen = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer())
    return buf.byteLength <= maxBytes ? buf : null
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }

  if (total === 0) return null
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export const persistRemoteCoverUrl = async (
  event: H3Event,
  rawUrl: string,
): Promise<string | null> => {
  const initialUrl = isAllowedRemoteCoverUrl(rawUrl)
  if (!initialUrl) return null

  const cacheKey = `${resolveCoversDir(event)}::${initialUrl.href}`
  const cachedPath = remoteCoverUrlCache.get(cacheKey)
  if (cachedPath) {
    const existingFile = cachedPath.slice(COVER_API_PREFIX.length)
    const fileOnDisk = await stat(resolve(resolveCoversDir(event), existingFile)).catch(() => null)
    if (fileOnDisk?.isFile()) {
      return cachedPath
    }
    remoteCoverUrlCache.delete(cacheKey)
  }

  const inFlight = inFlightRemoteDownloads.get(cacheKey)
  if (inFlight) return inFlight

  const downloadPromise = (async () => {
    try {
      let currentUrl = initialUrl
      let response: Response | null = null

      for (let hop = 0; hop <= MAX_REMOTE_REDIRECTS; hop += 1) {
        const res = await fetch(currentUrl.href, {
          headers: {
            'User-Agent': REMOTE_USER_AGENT,
            Accept: 'image/webp,image/jpeg,image/png,image/gif,*/*;q=0.8',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
        })

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location')
          if (!location || hop === MAX_REMOTE_REDIRECTS) return null
          const nextUrl = isAllowedRemoteCoverUrl(new URL(location, currentUrl).href)
          if (!nextUrl) return null
          currentUrl = nextUrl
          continue
        }

        response = res
        break
      }

      if (!response?.ok) return null
      const bytes = await readBoundedResponseBytes(response, MAX_COVER_BYTES)
      if (!bytes) return null

      const localUrl = await persistCoverBytes(event, bytes)
      if (localUrl) {
        if (remoteCoverUrlCache.size >= 1000) {
          const oldest = remoteCoverUrlCache.keys().next().value
          if (oldest) remoteCoverUrlCache.delete(oldest)
        }
        remoteCoverUrlCache.set(cacheKey, localUrl)
      }
      return localUrl
    } catch {
      return null
    } finally {
      inFlightRemoteDownloads.delete(cacheKey)
    }
  })()

  inFlightRemoteDownloads.set(cacheKey, downloadPromise)
  return downloadPromise
}

export const materializeCoverUrl = async (
  event: H3Event,
  coverUrl: string | undefined,
): Promise<string | undefined> => {
  const trimmed = coverUrl?.trim()
  if (!trimmed) return undefined

  if (isLocalCoverUrl(trimmed)) {
    return trimmed
  }

  if (trimmed.startsWith('data:image/')) {
    const saved = await persistDataUrlCover(event, trimmed)
    if (saved) return saved
    // Fallback to inline data URL only if small enough for JSON storage
    return trimmed.length <= 65_536 ? trimmed : undefined
  }

  if (trimmed.startsWith('https://')) {
    const saved = await persistRemoteCoverUrl(event, trimmed)
    return saved ?? trimmed
  }

  if (trimmed.startsWith('http://')) {
    return trimmed
  }

  return undefined
}

export const readStoredCover = async (
  event: H3Event,
  fileName: string,
): Promise<{ data: Buffer; mime: string } | null> => {
  const cleanName = validateCoverFileName(fileName)
  const coversDir = resolveCoversDir(event)
  const targetPath = assertWithinCoversDir(coversDir, resolve(coversDir, cleanName))
  const data = await readFile(targetPath).catch(() => null)
  if (!data) return null

  return {
    data,
    mime: getMimeForCoverFile(cleanName),
  }
}
