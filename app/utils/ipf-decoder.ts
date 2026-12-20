// Clean-room SPS/CAPS IPF floppy image decoder -> UAE-1ADF / FDI 2.0 converter.
// Algorithm based on the documented SPS IPF specification and MAME's BSD-3-Clause
// clean-room decoder (ipf_dsk.cpp) so copy-protected Amiga .ipf images run
// natively inside PUAE WebAssembly without requiring external native capsimg.so.

import { zipSync } from 'fflate'

const IPF_MAGIC = new Uint8Array([
  0x43, 0x41, 0x50, 0x53, 0x00, 0x00, 0x00, 0x0c, 0x1c, 0xd5, 0x73, 0xba,
])

const CELL_KIND_MASK = 0xc0000000
const CELL_TIME_MASK = 0x3fffffff
const CELL_0 = 0x00000000
const CELL_1 = 0x40000000
const CELL_WEAK = 0x80000000

const NOMINAL_CELL_NS = 2000

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let crc = i
    for (let j = 0; j < 8; j++) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
    table[i] = crc >>> 0
  }
  return table
})()

export const computeIpfCrc32 = (
  data: Uint8Array,
  start = 0,
  length = data.byteLength - start,
  zeroRangeStart = -1,
  zeroRangeEnd = -1,
): number => {
  let crc = 0xffffffff
  const end = start + length
  for (let i = start; i < end; i++) {
    const byte = i >= zeroRangeStart && i < zeroRangeEnd ? 0 : (data[i] ?? 0)
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return ~crc >>> 0
}

const getU32BE = (data: Uint8Array, offset: number): number =>
  (((data[offset] ?? 0) << 24) |
    ((data[offset + 1] ?? 0) << 16) |
    ((data[offset + 2] ?? 0) << 8) |
    (data[offset + 3] ?? 0)) >>>
  0

const setU16BE = (out: Uint8Array, offset: number, value: number) => {
  out[offset] = (value >>> 8) & 0xff
  out[offset + 1] = value & 0xff
}

const setU24BE = (out: Uint8Array, offset: number, value: number) => {
  out[offset] = (value >>> 16) & 0xff
  out[offset + 1] = (value >>> 8) & 0xff
  out[offset + 2] = value & 0xff
}

const setU32BE = (out: Uint8Array, offset: number, value: number) => {
  out[offset] = (value >>> 24) & 0xff
  out[offset + 1] = (value >>> 16) & 0xff
  out[offset + 2] = (value >>> 8) & 0xff
  out[offset + 3] = value & 0xff
}

export const isIpfBytes = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength < IPF_MAGIC.byteLength) return false
  for (let i = 0; i < IPF_MAGIC.byteLength; i++) {
    if (bytes[i] !== IPF_MAGIC[i]) return false
  }
  return true
}

interface RawTrackInfo {
  infoSet: boolean
  cylinder: number
  head: number
  densityType: number
  signalType: number
  sizeBytes: number
  indexBytes: number
  indexCells: number
  dataSizeCells: number
  gapSizeCells: number
  sizeCells: number
  blockCount: number
  process: number
  weakBits: number
  data: Uint8Array | null
  dataSize: number
}

export interface DecodedIpfTrack {
  cylinder: number
  head: number
  densityType: number
  hasWeakBits: boolean
  cells: Uint32Array
}

export interface DecodedIpfDisk {
  minCylinder: number
  maxCylinder: number
  minHead: number
  maxHead: number
  encoderType: number
  hasVariableTiming: boolean
  tracks: DecodedIpfTrack[]
}

export interface ConvertedIpfDisk {
  fileName: string
  data: Uint8Array
  format: 'uae-1adf' | 'fdi2'
  trackCount: number
}

const createEmptyTrackInfo = (): RawTrackInfo => ({
  infoSet: false,
  cylinder: 0,
  head: 0,
  densityType: 0,
  signalType: 0,
  sizeBytes: 0,
  indexBytes: 0,
  indexCells: 0,
  dataSizeCells: 0,
  gapSizeCells: 0,
  sizeCells: 0,
  blockCount: 0,
  process: 0,
  weakBits: 0,
  data: null,
  dataSize: 0,
})

const readVarBe = (
  data: Uint8Array,
  offset: number,
  count: number,
): { value: number; next: number } => {
  let value = 0
  let pos = offset
  for (let i = 0; i < count; i++) {
    value = value * 256 + (data[pos++] ?? 0)
  }
  return { value, next: pos }
}

interface MfmCursor {
  tpos: number
  context: boolean
}

const trackWriteRaw = (
  track: Uint32Array,
  cursor: MfmCursor,
  data: Uint8Array,
  dataOffset: number,
  cells: number,
) => {
  for (let i = 0; i < cells; i++) {
    const bit = ((data[dataOffset + (i >>> 3)] ?? 0) & (0x80 >>> (i & 7))) !== 0
    track[cursor.tpos++] = bit ? CELL_1 : CELL_0
  }
  if (cells > 0) {
    cursor.context = track[cursor.tpos - 1] === CELL_1
  }
}

const trackWriteMfm = (
  track: Uint32Array,
  cursor: MfmCursor,
  pattern: Uint8Array,
  patternOffset: number,
  startOffset: number,
  patBitLen: number,
  cells: number,
) => {
  const patCellLen = patBitLen * 2
  if (patCellLen <= 0) return
  for (let i = 0; i < cells; i++) {
    const rawPos = i + startOffset
    const pos = ((rawPos % patCellLen) + patCellLen) % patCellLen
    const bit = ((pattern[patternOffset + (pos >>> 4)] ?? 0) & (0x80 >>> ((pos >>> 1) & 7))) !== 0
    if ((pos & 1) !== 0) {
      track[cursor.tpos++] = bit ? CELL_1 : CELL_0
      cursor.context = bit
    } else {
      track[cursor.tpos++] = cursor.context || bit ? CELL_0 : CELL_1
    }
  }
}

const trackWriteWeak = (track: Uint32Array, cursor: MfmCursor, cells: number) => {
  for (let i = 0; i < cells; i++) {
    track[cursor.tpos++] = CELL_WEAK
  }
}

const generateBlockData = (
  data: Uint8Array,
  startOffset: number,
  dlimit: number,
  track: Uint32Array,
  tStart: number,
  tLimit: number,
  dmb: boolean,
  raw: boolean,
  cursor: MfmCursor,
): boolean => {
  let pos = startOffset
  cursor.tpos = tStart

  for (;;) {
    if (pos >= dlimit) return false
    const val = data[pos++] ?? 0
    const count = val >>> 5
    if (count > dlimit - pos) return false
    const { value: param, next } = readVarBe(data, pos, count)
    pos = next

    const tLeft = tLimit - cursor.tpos
    let bitCount = dmb ? param : param * 8
    let byteCount = Math.ceil(bitCount / 8)

    switch (val & 0x1f) {
      case 0:
        return tLeft === 0

      case 1:
        if (raw) return false
        if (bitCount > tLeft || byteCount > dlimit - pos) return false
        trackWriteRaw(track, cursor, data, pos, bitCount)
        pos += byteCount
        break

      case 2:
      case 3:
        if (raw) return false
        if (2 * bitCount > tLeft || byteCount > dlimit - pos) return false
        trackWriteMfm(track, cursor, data, pos, 0, bitCount, 2 * bitCount)
        pos += byteCount
        break

      case 4:
        if (!raw) return false
        bitCount = param * 8
        byteCount = param
        if (bitCount > tLeft || byteCount > dlimit - pos) return false
        trackWriteRaw(track, cursor, data, pos, bitCount)
        pos += byteCount
        break

      case 5:
        if (raw) return false
        if (2 * bitCount > tLeft) return false
        trackWriteWeak(track, cursor, 2 * bitCount)
        cursor.context = false
        break

      default:
        return false
    }
  }
}

const gapDescriptionToReservedSize = (
  data: Uint8Array,
  startOffset: number,
  dlimit: number,
): { ok: boolean; resSize: number; next: number } => {
  let pos = startOffset
  let resSize = 0
  for (;;) {
    if (pos >= dlimit) return { ok: false, resSize: 0, next: pos }
    const val = data[pos++] ?? 0
    const count = val >>> 5
    if (count > dlimit - pos) return { ok: false, resSize: 0, next: pos }
    const { value: param, next } = readVarBe(data, pos, count)
    pos = next

    switch (val & 0x1f) {
      case 0:
        return { ok: true, resSize, next: pos }
      case 1:
        resSize += param * 2
        break
      case 2:
        pos += Math.ceil(param / 8)
        break
      default:
        return { ok: false, resSize: 0, next: pos }
    }
  }
}

const generateGapFromDescription = (
  data: Uint8Array,
  startOffset: number,
  dlimit: number,
  track: Uint32Array,
  tStart: number,
  size: number,
  pre: boolean,
  cursor: MfmCursor,
): { ok: boolean; next: number } => {
  const probe = gapDescriptionToReservedSize(data, startOffset, dlimit)
  if (!probe.ok || probe.resSize > size) {
    return { ok: false, next: startOffset }
  }

  const pattern = new Uint8Array(16)
  let patternSize = 0
  let pos = startOffset
  let written = 0
  let blockSize = 0
  cursor.tpos = tStart

  for (;;) {
    if (pos >= dlimit) return { ok: false, next: pos }
    const val = data[pos++] ?? 0
    const count = val >>> 5
    if (count > dlimit - pos) return { ok: false, next: pos }
    const { value: param, next } = readVarBe(data, pos, count)
    pos = next

    switch (val & 0x1f) {
      case 0:
        return { ok: written === size, next: pos }

      case 1:
        if (blockSize !== 0) return { ok: false, next: pos }
        blockSize = param * 2
        patternSize = 0
        break

      case 2: {
        patternSize = param
        if (patternSize > pattern.byteLength * 8) return { ok: false, next: pos }
        const patBytes = Math.ceil(patternSize / 8)
        if (patBytes > dlimit - pos) return { ok: false, next: pos }
        pattern.fill(0)
        pattern.set(data.subarray(pos, pos + patBytes), 0)
        pos += patBytes

        if (pre) {
          if (pos < dlimit && ((data[pos] ?? 0) & 0x1f) === 0) {
            blockSize = size - written
          } else if (blockSize === 0) {
            blockSize = patternSize
          }
          if (written + blockSize > size) return { ok: false, next: pos }
          trackWriteMfm(track, cursor, pattern, 0, 0, patternSize, blockSize)
          written += blockSize
        } else {
          if (written === 0 && blockSize !== 0 && probe.resSize !== size) {
            blockSize = size - (probe.resSize - blockSize)
          }
          if (blockSize === 0) {
            blockSize = size - probe.resSize
          }
          if (written + blockSize > size) return { ok: false, next: pos }
          trackWriteMfm(track, cursor, pattern, 0, -blockSize, patternSize, blockSize)
          written += blockSize
        }
        blockSize = 0
        break
      }

      default:
        return { ok: false, next: pos }
    }
  }
}

const generateBlockGap = (
  gapType: number,
  gapCells: number,
  patternByte: number,
  ipos: number,
  data: Uint8Array,
  gapOffset: number,
  dlimit: number,
  track: Uint32Array,
  tStart: number,
  cursor: MfmCursor,
): { ok: boolean; spos: number } => {
  if (gapCells === 0) {
    return { ok: true, spos: 0 }
  }

  switch (gapType) {
    case 0: {
      const pattern = new Uint8Array([patternByte & 0xff])
      const spos = ipos >= 16 && ipos + 16 <= gapCells ? ipos : gapCells >>> 1
      cursor.tpos = tStart
      trackWriteMfm(track, cursor, pattern, 0, 0, 8, spos)
      let delta = 0
      if ((gapCells & 1) !== 0) {
        track[cursor.tpos++] = CELL_0
        delta = 1
      }
      trackWriteMfm(track, cursor, pattern, 0, spos + delta - gapCells, 8, gapCells - spos - delta)
      return { ok: true, spos }
    }

    case 1: {
      const spos = ipos >= 16 && ipos < gapCells - 16 ? ipos : 0
      const res = generateGapFromDescription(
        data,
        gapOffset,
        dlimit,
        track,
        tStart,
        gapCells,
        true,
        cursor,
      )
      return { ok: res.ok, spos }
    }

    case 2: {
      const spos = ipos >= 16 && ipos < gapCells - 16 ? ipos : gapCells
      const res = generateGapFromDescription(
        data,
        gapOffset,
        dlimit,
        track,
        tStart,
        gapCells,
        false,
        cursor,
      )
      return { ok: res.ok, spos }
    }

    case 3: {
      const preProbe = gapDescriptionToReservedSize(data, gapOffset, dlimit)
      if (!preProbe.ok) return { ok: false, spos: 0 }
      const postProbe = gapDescriptionToReservedSize(data, preProbe.next, dlimit)
      if (!postProbe.ok) return { ok: false, spos: 0 }

      let presize = preProbe.resSize
      let postsize = postProbe.resSize
      const delta = gapCells & 1
      const usable = gapCells - delta

      if (presize + postsize > usable) {
        const rem = presize + postsize - usable
        let rem0 = rem >>> 1
        let rem1 = rem - rem0
        if (presize < rem0) {
          rem1 += rem0 - presize
          rem0 = presize
        }
        if (postsize < rem1) {
          rem0 += rem1 - postsize
          rem1 = postsize
        }
        presize -= rem0
        postsize -= rem1
      }

      let spos: number
      if (ipos >= 16 && ipos < gapCells - 16) {
        spos = Math.min(Math.max(ipos, presize), usable - postsize)
      } else {
        spos = presize + ((usable - presize - postsize) >>> 1)
      }

      const preRes = generateGapFromDescription(
        data,
        gapOffset,
        dlimit,
        track,
        tStart,
        spos,
        true,
        cursor,
      )
      if (!preRes.ok) return { ok: false, spos: 0 }
      if (delta !== 0) {
        track[tStart + spos] = CELL_0
      }
      const postRes = generateGapFromDescription(
        data,
        preRes.next,
        dlimit,
        track,
        tStart + spos + delta,
        gapCells - spos - delta,
        false,
        cursor,
      )
      return { ok: postRes.ok, spos }
    }

    default:
      return { ok: false, spos: 0 }
  }
}

const setTimingRange = (track: Uint32Array, start: number, end: number, timeNs: number) => {
  const safeStart = Math.max(0, start)
  const safeEnd = Math.min(track.length, end)
  for (let i = safeStart; i < safeEnd; i++) {
    track[i] = ((track[i] ?? 0) & CELL_KIND_MASK) | (timeNs & CELL_TIME_MASK)
  }
}

const applyTrackTimings = (
  t: RawTrackInfo,
  track: Uint32Array,
  dataPos: Uint32Array,
  gapPos: Uint32Array,
): boolean => {
  setTimingRange(track, 0, track.length, NOMINAL_CELL_NS)

  switch (t.densityType) {
    case 2:
      return true

    case 3: // Copylock Amiga
      if (t.blockCount >= 5) {
        setTimingRange(track, gapPos[3] ?? 0, dataPos[4] ?? 0, 1890)
        setTimingRange(track, dataPos[4] ?? 0, gapPos[4] ?? 0, 1890)
      }
      if (t.blockCount >= 6) {
        setTimingRange(track, gapPos[4] ?? 0, dataPos[5] ?? 0, 1990)
        setTimingRange(track, dataPos[5] ?? 0, gapPos[5] ?? 0, 1990)
      }
      if (t.blockCount >= 7) {
        setTimingRange(track, gapPos[5] ?? 0, dataPos[6] ?? 0, 2090)
        setTimingRange(track, dataPos[6] ?? 0, gapPos[6] ?? 0, 2090)
      }
      return true

    case 4: // Copylock Old
      if (t.blockCount >= 1) {
        setTimingRange(track, gapPos[t.blockCount - 1] ?? 0, track.length, 1890)
        setTimingRange(track, dataPos[0] ?? 0, gapPos[0] ?? 0, 1890)
      }
      if (t.blockCount >= 2) {
        setTimingRange(track, gapPos[0] ?? 0, dataPos[1] ?? 0, 1990)
        setTimingRange(track, dataPos[1] ?? 0, gapPos[1] ?? 0, 1990)
      }
      if (t.blockCount >= 3) {
        setTimingRange(track, gapPos[1] ?? 0, dataPos[2] ?? 0, 2090)
        setTimingRange(track, dataPos[2] ?? 0, gapPos[2] ?? 0, 2090)
      }
      return true

    case 5: // Copylock ST
      if (t.blockCount >= 6) {
        setTimingRange(track, dataPos[5] ?? 0, gapPos[5] ?? 0, 2100)
      }
      return true

    case 6: // Speedlock
      if (t.blockCount >= 2) {
        setTimingRange(track, dataPos[1] ?? 0, gapPos[1] ?? 0, 2200)
      }
      if (t.blockCount >= 3) {
        setTimingRange(track, dataPos[2] ?? 0, gapPos[2] ?? 0, 1800)
      }
      return true

    case 7: // Speedlock Old
      if (t.blockCount >= 2) {
        setTimingRange(track, dataPos[1] ?? 0, gapPos[1] ?? 0, 2100)
      }
      return true

    case 8: // Adam Brierley
      if (t.blockCount >= 2) setTimingRange(track, dataPos[1] ?? 0, gapPos[1] ?? 0, 2200)
      if (t.blockCount >= 3) setTimingRange(track, dataPos[2] ?? 0, gapPos[2] ?? 0, 2100)
      if (t.blockCount >= 5) setTimingRange(track, dataPos[4] ?? 0, gapPos[4] ?? 0, 1900)
      if (t.blockCount >= 6) setTimingRange(track, dataPos[5] ?? 0, gapPos[5] ?? 0, 1800)
      if (t.blockCount >= 7) setTimingRange(track, dataPos[6] ?? 0, gapPos[6] ?? 0, 1700)
      return true

    case 9: {
      // Speed key bitmask from block 0 gap pattern/value field
      const mask = t.data ? getU32BE(t.data, 24) : 0
      for (let i = 1; i < t.blockCount; i++) {
        const fast = (mask & (1 << (i - 1))) !== 0
        setTimingRange(track, dataPos[i] ?? 0, gapPos[i] ?? 0, fast ? 1900 : 2100)
      }
      return true
    }

    default:
      return false
  }
}

const rotateLeft = (arr: Uint32Array, offset: number): Uint32Array => {
  const n = arr.length
  if (n === 0) return arr
  const shift = ((offset % n) + n) % n
  if (shift === 0) return arr
  const rotated = new Uint32Array(n)
  rotated.set(arr.subarray(shift), 0)
  rotated.set(arr.subarray(0, shift), n - shift)
  return rotated
}

const decodeTrack = (t: RawTrackInfo, encoderType: number): DecodedIpfTrack | null => {
  if (t.sizeCells === 0) return null

  if (t.densityType === 1) {
    // Unformatted / noise track
    const cells = new Uint32Array(t.sizeCells)
    cells.fill(CELL_WEAK | NOMINAL_CELL_NS)
    return {
      cylinder: t.cylinder,
      head: t.head,
      densityType: t.densityType,
      hasWeakBits: true,
      cells,
    }
  }

  if (!t.data || t.dataSize < 32 * t.blockCount) {
    throw new Error(`Piste IPF ${t.cylinder}.${t.head} tronquée ou corrompue.`)
  }

  let realSize = 0
  for (let i = 0; i < t.blockCount; i++) {
    const thead = i * 32
    const dataCells = getU32BE(t.data, thead)
    const rawGapCells = getU32BE(t.data, thead + 4)
    realSize += dataCells + (rawGapCells < 8 ? 0 : rawGapCells)
  }

  if (realSize === 0 || t.indexCells >= realSize) {
    throw new Error(`Géométrie de piste IPF invalide (${t.cylinder}.${t.head}).`)
  }

  let track = new Uint32Array(realSize)
  const dataPos = new Uint32Array(t.blockCount + 1)
  const gapPos = new Uint32Array(t.blockCount)
  const cursor: MfmCursor = { tpos: 0, context: false }
  let pos = 0

  for (let i = 0; i < t.blockCount; i++) {
    const thead = i * 32
    const dataCells = getU32BE(t.data, thead)
    const rawGapCells = getU32BE(t.data, thead + 4)
    const gapCells = rawGapCells < 8 ? 0 : rawGapCells
    const gapOffset = getU32BE(t.data, thead + 8)
    const encoder = getU32BE(t.data, thead + 16)
    const flags = encoderType === 1 ? 0 : getU32BE(t.data, thead + 20)
    const gapPattern = getU32BE(t.data, thead + 24)
    const dataOffset = getU32BE(t.data, thead + 28)

    if (encoder !== 1 && encoder !== 2) {
      throw new Error(
        `Encodeur de bloc IPF inconnu (${encoder}) sur piste ${t.cylinder}.${t.head}.`,
      )
    }

    const raw = encoder === 2
    const gapType = flags & 3
    const dmb = (flags & 4) !== 0
    const dpos = pos
    const gpos = dpos + dataCells
    pos = gpos + gapCells

    if (pos > realSize) {
      throw new Error(`Débordement de piste IPF (${t.cylinder}.${t.head}).`)
    }

    dataPos[i] = dpos
    gapPos[i] = gpos

    if (!generateBlockData(t.data, dataOffset, t.dataSize, track, dpos, gpos, dmb, raw, cursor)) {
      throw new Error(`Échec du décodage de bloc IPF (${t.cylinder}.${t.head} #${i}).`)
    }

    const iposTarget = i === t.blockCount - 1 ? realSize - t.indexCells : 0xffffffff
    const gapIpos = iposTarget > gpos ? iposTarget - gpos : 0
    const gapRes = generateBlockGap(
      gapType,
      gapCells,
      gapPattern,
      gapIpos,
      t.data,
      gapOffset,
      t.dataSize,
      track,
      gpos,
      cursor,
    )
    if (!gapRes.ok) {
      throw new Error(`Échec du décodage gap IPF (${t.cylinder}.${t.head} #${i}).`)
    }
  }

  if (pos !== realSize) {
    throw new Error(`Longueur de piste IPF incohérente (${t.cylinder}.${t.head}).`)
  }
  dataPos[t.blockCount] = pos

  if (!applyTrackTimings(t, track, dataPos, gapPos)) {
    throw new Error(
      `Densité IPF non supportée (${t.densityType}) sur piste ${t.cylinder}.${t.head}.`,
    )
  }

  if (t.indexCells > 0) {
    track = rotateLeft(track, realSize - t.indexCells)
  }

  let hasWeakBits = t.weakBits !== 0
  if (!hasWeakBits) {
    for (let i = 0; i < track.length; i++) {
      if (((track[i] ?? 0) & CELL_KIND_MASK) === CELL_WEAK) {
        hasWeakBits = true
        break
      }
    }
  }

  return {
    cylinder: t.cylinder,
    head: t.head,
    densityType: t.densityType,
    hasWeakBits,
    cells: track,
  }
}

export const decodeIpfImage = (ipfBytes: Uint8Array): DecodedIpfDisk => {
  if (!isIpfBytes(ipfBytes)) {
    throw new Error("En-tête CAPS/IPF invalide : ce fichier n'est pas une image IPF valide.")
  }

  const trackMap = new Map<number, RawTrackInfo>()
  const getTrackInfo = (key: number): RawTrackInfo => {
    if (key > 1000) {
      throw new Error(`Index de piste IPF hors limites (${key}).`)
    }
    let info = trackMap.get(key)
    if (!info) {
      info = createEmptyTrackInfo()
      trackMap.set(key, info)
    }
    return info
  }

  let infoSeen = false
  let encoderType = 0
  let minCylinder = 0
  let maxCylinder = 79
  let minHead = 0
  let maxHead = 1

  let pos = 0
  while (pos < ipfBytes.byteLength) {
    if (ipfBytes.byteLength - pos < 12) {
      throw new Error('Archive IPF tronquée.')
    }
    const tagId = getU32BE(ipfBytes, pos)
    const tagSize = getU32BE(ipfBytes, pos + 4)
    const expectedCrc = getU32BE(ipfBytes, pos + 8)
    if (tagSize < 12 || pos + tagSize > ipfBytes.byteLength) {
      throw new Error('Taille de bloc IPF invalide.')
    }

    const actualCrc = computeIpfCrc32(ipfBytes, pos, tagSize, pos + 8, pos + 12)
    if (actualCrc !== expectedCrc) {
      throw new Error('Somme de contrôle CRC32 invalide dans le fichier IPF.')
    }

    const tagOffset = pos
    pos += tagSize

    switch (tagId) {
      case 0x43415053: // CAPS
        if (tagSize !== 12) throw new Error('Bloc CAPS IPF invalide.')
        break

      case 0x494e464f: {
        // INFO
        if (tagSize !== 96) throw new Error('Bloc INFO IPF invalide.')
        const mediaType = getU32BE(ipfBytes, tagOffset + 12)
        encoderType = getU32BE(ipfBytes, tagOffset + 16)
        const encoderRevision = getU32BE(ipfBytes, tagOffset + 20)
        if (mediaType !== 1 || (encoderType !== 1 && encoderType !== 2) || encoderRevision !== 1) {
          throw new Error('Type ou révision encodeur IPF non supporté.')
        }
        minCylinder = getU32BE(ipfBytes, tagOffset + 36)
        maxCylinder = getU32BE(ipfBytes, tagOffset + 40)
        minHead = getU32BE(ipfBytes, tagOffset + 44)
        maxHead = getU32BE(ipfBytes, tagOffset + 48)
        infoSeen = true
        break
      }

      case 0x494d4745: {
        // IMGE
        if (tagSize !== 80) throw new Error('Bloc IMGE IPF invalide.')
        const dataKey = getU32BE(ipfBytes, tagOffset + 64)
        const t = getTrackInfo(dataKey)
        t.infoSet = true
        t.cylinder = getU32BE(ipfBytes, tagOffset + 12)
        t.head = getU32BE(ipfBytes, tagOffset + 16)
        t.densityType = getU32BE(ipfBytes, tagOffset + 20)
        t.signalType = getU32BE(ipfBytes, tagOffset + 24)
        t.sizeBytes = getU32BE(ipfBytes, tagOffset + 28)
        t.indexBytes = getU32BE(ipfBytes, tagOffset + 32)
        t.indexCells = getU32BE(ipfBytes, tagOffset + 36)
        t.dataSizeCells = getU32BE(ipfBytes, tagOffset + 40)
        t.gapSizeCells = getU32BE(ipfBytes, tagOffset + 44)
        t.sizeCells = getU32BE(ipfBytes, tagOffset + 48)
        t.blockCount = getU32BE(ipfBytes, tagOffset + 52)
        t.process = getU32BE(ipfBytes, tagOffset + 56)
        t.weakBits = getU32BE(ipfBytes, tagOffset + 60)
        if (t.signalType !== 1 || t.process !== 0) {
          throw new Error(`Signal IPF non supporté sur piste ${t.cylinder}.${t.head}.`)
        }
        break
      }

      case 0x44415441: {
        // DATA
        if (tagSize !== 28) throw new Error('Bloc DATA IPF invalide.')
        const dataSize = getU32BE(ipfBytes, tagOffset + 12)
        const dataCrc = getU32BE(ipfBytes, tagOffset + 20)
        const dataKey = getU32BE(ipfBytes, tagOffset + 24)
        if (dataSize > ipfBytes.byteLength - pos) {
          throw new Error('Données de piste IPF tronquées.')
        }
        const payload = ipfBytes.subarray(pos, pos + dataSize)
        if (dataSize > 0 && computeIpfCrc32(payload) !== dataCrc) {
          throw new Error(`CRC32 de piste IPF invalide (clé ${dataKey}).`)
        }
        const t = getTrackInfo(dataKey)
        t.data = payload
        t.dataSize = dataSize
        pos += dataSize
        break
      }

      default:
        // Safe to skip auxiliary chunks (CTEI, CTEX, TRCK, etc.)
        break
    }
  }

  if (!infoSeen) {
    throw new Error('Bloc INFO manquant dans le fichier IPF.')
  }

  const tracks: DecodedIpfTrack[] = []
  let hasVariableTiming = false

  for (const raw of trackMap.values()) {
    if (!raw.infoSet) continue
    const decoded = decodeTrack(raw, encoderType)
    if (!decoded) continue
    if (decoded.densityType >= 3) {
      hasVariableTiming = true
    }
    tracks.push(decoded)
  }

  tracks.sort((a, b) => a.cylinder * 2 + a.head - (b.cylinder * 2 + b.head))

  return {
    minCylinder,
    maxCylinder,
    minHead,
    maxHead,
    encoderType,
    hasVariableTiming,
    tracks,
  }
}

// Deterministic PRNG for multi-revolution weak-bit variation in UAE-1ADF
const packCellsToMfmBytes = (cells: Uint32Array, seed: number): Uint8Array => {
  const byteLen = Math.ceil(cells.length / 8)
  const evenByteLen = byteLen + (byteLen & 1)
  const out = new Uint8Array(evenByteLen)
  let state = (seed ^ 0x9e3779b9) >>> 0
  let prevWasOne = false

  for (let i = 0; i < cells.length; i++) {
    const kind = (cells[i] ?? 0) & CELL_KIND_MASK
    let bit = false
    if (kind === CELL_1) {
      bit = true
    } else if (kind === CELL_WEAK) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      bit = !prevWasOne && (state & 0x40000000) !== 0
    }
    prevWasOne = bit
    if (bit) {
      out[i >>> 3] = (out[i >>> 3] ?? 0) | (0x80 >>> (i & 7))
    }
  }
  return out
}

export const encodeDecodedIpfToExtendedAdf = (disk: DecodedIpfDisk): Uint8Array => {
  const heads = Math.max(2, disk.maxHead + 1)
  const numTracks = Math.min(168, Math.max(160, (disk.maxCylinder + 1) * heads))
  const bySlot = new Map<number, DecodedIpfTrack>()
  for (const track of disk.tracks) {
    bySlot.set(track.cylinder * heads + track.head, track)
  }

  const payloads: Array<{ revolutions: number; bitLen: number; bytes: Uint8Array }> = []
  let totalPayloadBytes = 0

  for (let slot = 0; slot < numTracks; slot++) {
    const track = bySlot.get(slot)
    if (!track || track.cells.length === 0) {
      payloads.push({ revolutions: 1, bitLen: 0, bytes: new Uint8Array(0) })
      continue
    }

    const revolutions = track.hasWeakBits ? 3 : 1
    const bitLen = track.cells.length
    const revByteLen = Math.ceil(bitLen / 8)
    const evenRevByteLen = revByteLen + (revByteLen & 1)
    const combined = new Uint8Array(evenRevByteLen * revolutions)

    for (let r = 0; r < revolutions; r++) {
      const revBytes = packCellsToMfmBytes(track.cells, (slot + 1) * 31 + r * 997)
      combined.set(revBytes, r * evenRevByteLen)
    }

    payloads.push({ revolutions, bitLen, bytes: combined })
    totalPayloadBytes += combined.byteLength
  }

  const headerSize = 8 + 4 + numTracks * 12
  const out = new Uint8Array(headerSize + totalPayloadBytes)

  // Magic "UAE-1ADF"
  out.set(new TextEncoder().encode('UAE-1ADF'), 0)
  setU16BE(out, 8, 0)
  setU16BE(out, 10, numTracks)

  let dataCursor = headerSize
  for (let slot = 0; slot < numTracks; slot++) {
    const entry = payloads[slot]
    const hOff = 12 + slot * 12
    setU16BE(out, hOff, 0)
    out[hOff + 2] = Math.max(0, (entry?.revolutions ?? 1) - 1)
    out[hOff + 3] = 1 // raw MFM track
    const byteLen = entry?.bytes.byteLength ?? 0
    setU32BE(out, hOff + 4, byteLen)
    setU32BE(out, hOff + 8, entry?.bitLen ?? 0)
    if (entry && byteLen > 0) {
      out.set(entry.bytes, dataCursor)
      dataCursor += byteLen
    }
  }

  return out
}

const buildFdiLowLevelTrackPayload = (track: DecodedIpfTrack): Uint8Array => {
  const cells = track.cells
  const n = cells.length
  if (n === 0) return new Uint8Array(0)

  // Convert cell stream (CELL_0/CELL_1/CELL_WEAK + cell timing in ns) into flux pulse widths.
  // Ensure every pulse spans at least 2 cells (valid MFM RLL(1,3)) so fdi2_decode stays locked.
  const pulseWidths: number[] = []
  const pulseIsWeak: boolean[] = []

  // Find first transition so the track wraps cleanly back to pulse 0
  let firstOne = -1
  for (let i = 0; i < n; i++) {
    if (((cells[i] ?? 0) & CELL_KIND_MASK) === CELL_1) {
      firstOne = i
      break
    }
  }
  if (firstOne === -1) return new Uint8Array(0)

  let accumTime = 0
  let accumCells = 0
  let weakSeen = false
  let weakGapCells = 0

  for (let step = 1; step <= n; step++) {
    const idx = (firstOne + step) % n
    const cell = cells[idx] ?? 0
    const kind = cell & CELL_KIND_MASK
    const timeNs = cell & CELL_TIME_MASK || NOMINAL_CELL_NS

    accumTime += timeNs
    accumCells += 1

    if (kind === CELL_WEAK) {
      weakSeen = true
      weakGapCells += 1
      // Inject weak transitions every 3 cells across long noise/weak spans
      if (weakGapCells >= 3 && accumCells >= 2) {
        pulseWidths.push(accumTime)
        pulseIsWeak.push(true)
        accumTime = 0
        accumCells = 0
        weakGapCells = 0
      }
      continue
    }

    weakGapCells = 0
    if (kind === CELL_1 && accumCells >= 2) {
      pulseWidths.push(accumTime)
      pulseIsWeak.push(weakSeen)
      accumTime = 0
      accumCells = 0
      weakSeen = false
    }
  }

  if (accumTime > 0 && pulseWidths.length > 0) {
    pulseWidths[0] = (pulseWidths[0] ?? 0) + accumTime
  }

  const pulses = pulseWidths.length
  if (pulses < 2) return new Uint8Array(0)

  const avgSize = pulses * 4
  // Always include uncompressed idxp (pulses * 4 bytes) so fdi2raw.c initializes idx_off1/2/3 cleanly
  const idxSize = pulses * 4
  const rawLen = 4 + 12 + avgSize + idxSize
  const paddedBlocks = Math.ceil(rawLen / 256)
  const payload = new Uint8Array(paddedBlocks * 256)

  setU32BE(payload, 0, pulses)
  setU24BE(payload, 4, avgSize) // avgp uncompressed (mode 0)
  setU24BE(payload, 7, 0) // minp unused
  setU24BE(payload, 10, 0) // maxp unused
  setU24BE(payload, 13, idxSize) // idxp uncompressed (mode 0)

  let cursor = 16
  for (let i = 0; i < pulses; i++) {
    setU32BE(payload, cursor, pulseWidths[i] ?? 4000)
    cursor += 4
  }

  // fdi_decompress (mode 0) reads pulses uint32be words and stores them in little-endian memory,
  // while decode_lowlevel_track reads 2-byte pairs (idx_off1=0, idx_off2=1, idx_off3=2):
  // pair k lives at bytes [2*k, 2*k+1], so uint32be at word w packs pair (2w+1) in high 16 bits
  // and pair (2w) in low 16 bits (with bytes reversed inside each 16-bit half by get_u32!).
  const getPair = (pIdx: number): [number, number] => {
    if (pIdx === 0) return [1, 1] // index pulse marker
    if (pIdx < pulses && pulseIsWeak[pIdx]) return [1, 0] // flaky/weak pulse (50% probability)
    return [2, 0] // stable pulse
  }

  for (let w = 0; w < pulses; w++) {
    const [a0, a1] = getPair(w * 2)
    const [b0, b1] = getPair(w * 2 + 1)
    // On little-endian WASM: get_u32([b1, b0, a1, a0]) writes bytes [a0, a1, b0, b1] in RAM!
    payload[cursor++] = b1
    payload[cursor++] = b0
    payload[cursor++] = a1
    payload[cursor++] = a0
  }

  return payload
}

export const encodeDecodedIpfToFdi2 = (disk: DecodedIpfDisk): Uint8Array => {
  const lastHead = Math.max(1, disk.maxHead)
  const heads = lastHead + 1
  const lastCylinder = Math.min(83, Math.max(79, disk.maxCylinder))
  const numTracks = (lastCylinder + 1) * heads

  const bySlot = new Map<number, DecodedIpfTrack>()
  for (const track of disk.tracks) {
    bySlot.set(track.cylinder * heads + track.head, track)
  }

  const headerSize = numTracks > 180 ? 1024 : 512
  const header = new Uint8Array(headerSize)
  header.set(new TextEncoder().encode('Formatted Disk Image file'), 0)
  header[140] = 2 // FDI major version 2
  header[141] = 0 // FDI minor version 0
  setU16BE(header, 142, lastCylinder)
  header[144] = lastHead
  header[145] = 2 // 3.5" DD
  header[146] = 300 - 128 // 300 RPM
  header[147] = 1 // write-protected

  const trackPayloads: Uint8Array[] = []
  let totalPayloadBytes = 0

  for (let slot = 0; slot < numTracks; slot++) {
    const track = bySlot.get(slot)
    const payload =
      track && track.densityType !== 1 ? buildFdiLowLevelTrackPayload(track) : new Uint8Array(0)
    const blocks = payload.byteLength >>> 8

    if (blocks === 0 || blocks > 0x3fff) {
      header[152 + slot * 2] = 0x00
      header[152 + slot * 2 + 1] = 0x00
      trackPayloads.push(new Uint8Array(0))
    } else {
      header[152 + slot * 2] = 0x80 | ((blocks >>> 8) & 0x3f)
      header[152 + slot * 2 + 1] = blocks & 0xff
      trackPayloads.push(payload)
      totalPayloadBytes += payload.byteLength
    }
  }

  const out = new Uint8Array(headerSize + totalPayloadBytes)
  out.set(header, 0)
  let offset = headerSize
  for (const payload of trackPayloads) {
    if (payload.byteLength > 0) {
      out.set(payload, offset)
      offset += payload.byteLength
    }
  }
  return out
}

export const convertIpfToPlayableDisk = (
  ipfBytes: Uint8Array,
  sourceFileName: string,
): ConvertedIpfDisk => {
  const decoded = decodeIpfImage(ipfBytes)
  const baseName = sourceFileName.replace(/\.ipf$/i, '') || 'amiga-disk'

  if (decoded.hasVariableTiming) {
    return {
      fileName: `${baseName}.fdi`,
      data: encodeDecodedIpfToFdi2(decoded),
      format: 'fdi2',
      trackCount: decoded.tracks.length,
    }
  }

  return {
    fileName: `${baseName}.adf`,
    data: encodeDecodedIpfToExtendedAdf(decoded),
    format: 'uae-1adf',
    trackCount: decoded.tracks.length,
  }
}

export const convertIpfEntriesInZip = (
  entries: Record<string, Uint8Array>,
): { bytes: Uint8Array; convertedCount: number } => {
  const outEntries: Record<string, Uint8Array> = {}
  let convertedCount = 0

  for (const [entryPath, data] of Object.entries(entries)) {
    if (entryPath.toLowerCase().endsWith('.ipf') && isIpfBytes(data)) {
      const converted = convertIpfToPlayableDisk(data, entryPath.split('/').pop() ?? entryPath)
      const dir = entryPath.includes('/') ? entryPath.slice(0, entryPath.lastIndexOf('/') + 1) : ''
      outEntries[`${dir}${converted.fileName}`] = converted.data
      convertedCount += 1
    } else {
      outEntries[entryPath] = data
    }
  }

  return {
    bytes: zipSync(outEntries, { level: 0 }),
    convertedCount,
  }
}
