import type { SaveEncoding } from '~/types/emulator'

const FULL_HASH_MAX_BYTES = 32 * 1024 * 1024 // 32 MB
const SAMPLE_CHUNK_BYTES = 1024 * 1024 // 1 MB

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')

const fallbackHashHex = (data: Uint8Array): string => {
  let h1 = 0x811c9dc5n
  let h2 = 0xcbf29ce484222325n
  for (let i = 0; i < data.byteLength; i++) {
    const b = BigInt(data[i] ?? 0)
    h1 ^= b
    h1 = (h1 * 0x01000193n) & 0xffffffffffffffffn
    h2 ^= b
    h2 = (h2 * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return `${h1.toString(16).padStart(16, '0')}${h2.toString(16).padStart(16, '0')}`
}

export const computeSha256Hex = async (data: Uint8Array): Promise<string> => {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
    return bytesToHex(new Uint8Array(digest))
  }
  return fallbackHashHex(data)
}

export const computeRomFingerprint = async (blob: Blob): Promise<string> => {
  if (blob.size <= FULL_HASH_MAX_BYTES) {
    const buffer = await blob.arrayBuffer()
    return computeSha256Hex(new Uint8Array(buffer))
  }

  // Deterministic sampled fingerprint for large ISOs/archives (> 32 MB)
  const sizeHeader = new Uint8Array(8)
  new DataView(sizeHeader.buffer).setBigUint64(0, BigInt(blob.size), false)

  const midStart = Math.max(0, Math.floor((blob.size - SAMPLE_CHUNK_BYTES) / 2))
  const endStart = Math.max(0, blob.size - SAMPLE_CHUNK_BYTES)

  const [headBuf, midBuf, tailBuf] = await Promise.all([
    blob.slice(0, SAMPLE_CHUNK_BYTES).arrayBuffer(),
    blob.slice(midStart, midStart + SAMPLE_CHUNK_BYTES).arrayBuffer(),
    blob.slice(endStart, blob.size).arrayBuffer(),
  ])

  const combined = new Uint8Array(
    sizeHeader.byteLength + headBuf.byteLength + midBuf.byteLength + tailBuf.byteLength,
  )
  let offset = 0
  combined.set(sizeHeader, offset)
  offset += sizeHeader.byteLength
  combined.set(new Uint8Array(headBuf), offset)
  offset += headBuf.byteLength
  combined.set(new Uint8Array(midBuf), offset)
  offset += midBuf.byteLength
  combined.set(new Uint8Array(tailBuf), offset)

  return computeSha256Hex(combined)
}

const concatUint8Arrays = (chunks: Uint8Array[]): Uint8Array => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

const readAllChunks = async (stream: ReadableStream<Uint8Array>): Promise<Uint8Array> => {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) chunks.push(value)
  }
  return concatUint8Arrays(chunks)
}

export const compressPayload = async (
  data: Uint8Array,
): Promise<{ payload: Uint8Array; encoding: SaveEncoding }> => {
  if (typeof CompressionStream === 'undefined' || data.byteLength < 128) {
    return { payload: data, encoding: 'raw' }
  }

  try {
    const cs = new CompressionStream('gzip')
    const writer = cs.writable.getWriter()
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    void writer.write(copy)
    void writer.close()
    const compressed = await readAllChunks(cs.readable)
    if (compressed.byteLength < data.byteLength) {
      return { payload: compressed, encoding: 'gzip' }
    }
    return { payload: data, encoding: 'raw' }
  } catch {
    return { payload: data, encoding: 'raw' }
  }
}

export const decompressPayload = async (
  data: Uint8Array,
  encoding: SaveEncoding,
): Promise<Uint8Array> => {
  if (encoding !== 'gzip' || typeof DecompressionStream === 'undefined') {
    return data
  }

  const ds = new DecompressionStream('gzip')
  const writer = ds.writable.getWriter()
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  void writer.write(copy)
  void writer.close()
  return readAllChunks(ds.readable)
}

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o'
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`
}
