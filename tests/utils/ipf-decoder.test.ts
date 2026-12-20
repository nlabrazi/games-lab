import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  computeIpfCrc32,
  convertIpfEntriesInZip,
  convertIpfToPlayableDisk,
  decodeIpfImage,
  encodeDecodedIpfToExtendedAdf,
  encodeDecodedIpfToFdi2,
  isIpfBytes,
} from '../../app/utils/ipf-decoder'

const writeU32BE = (buf: Uint8Array, offset: number, val: number) => {
  buf[offset] = (val >>> 24) & 0xff
  buf[offset + 1] = (val >>> 16) & 0xff
  buf[offset + 2] = (val >>> 8) & 0xff
  buf[offset + 3] = val & 0xff
}

const makeTag = (
  id: string,
  totalSize: number,
  fillBody: (buf: Uint8Array) => void,
): Uint8Array => {
  const buf = new Uint8Array(totalSize)
  buf[0] = id.charCodeAt(0)
  buf[1] = id.charCodeAt(1)
  buf[2] = id.charCodeAt(2)
  buf[3] = id.charCodeAt(3)
  writeU32BE(buf, 4, totalSize)
  fillBody(buf)
  const crc = computeIpfCrc32(buf, 0, totalSize, 8, 12)
  writeU32BE(buf, 8, crc)
  return buf
}

// Builds a genuine spec-compliant SPS v2 .ipf binary with configurable densityType & block count
const buildSyntheticIpf = (
  options: { densityType?: number; blockCount?: number; includeWeak?: boolean } = {},
): Uint8Array => {
  const densityType = options.densityType ?? 2
  const blockCount = options.blockCount ?? 6
  const includeWeak = options.includeWeak ?? false

  const caps = makeTag('CAPS', 12, () => {})

  const info = makeTag('INFO', 96, (b) => {
    writeU32BE(b, 12, 1) // mediaType = floppy
    writeU32BE(b, 16, 2) // encoderType = SPS
    writeU32BE(b, 20, 1) // encoderRevision = 1
    writeU32BE(b, 36, 0) // minCylinder
    writeU32BE(b, 40, 0) // maxCylinder
    writeU32BE(b, 44, 0) // minHead
    writeU32BE(b, 48, 1) // maxHead
  })

  // Build track DATA payload: blockCount descriptors (32 bytes each) + shared MFM data stream
  // Data stream: 2-byte sync 0x4489 (16 raw cells) + 32 bytes MFM data (512 cells) + optional 4 weak bytes (64 cells) + end (0)
  const syncBytes = [0x44, 0x89]
  const sectorBytes = new Array(32).fill(0x55)
  const streamParts: number[] = [
    (1 << 5) | 1, // opcode 1 (sync raw cells), 1-byte param
    16, // 16 raw cells (dmb=1)
    ...syncBytes,
    (1 << 5) | 2, // opcode 2 (MFM data), 1-byte param
    256, // 256 data bits -> 512 MFM cells (wait: 256 fits in 2 bytes!)
  ]
  // Rebuild properly with 2-byte param for 256 bits
  streamParts.length = 0
  streamParts.push(
    (1 << 5) | 1,
    16,
    ...syncBytes,
    (2 << 5) | 2,
    0x01,
    0x00, // 256 bits = 32 bytes -> 512 MFM cells
    ...sectorBytes,
  )
  if (includeWeak) {
    streamParts.push((1 << 5) | 5, 32) // 32 weak data bits -> 64 weak cells
  }
  streamParts.push(0) // end of stream

  const dataCellsPerBlock = 16 + 512 + (includeWeak ? 64 : 0)
  const gapCellsPerBlock = 64
  const totalCells = (dataCellsPerBlock + gapCellsPerBlock) * blockCount

  const dataHeaderSize = blockCount * 32
  const payload = new Uint8Array(dataHeaderSize + streamParts.length)
  for (let i = 0; i < blockCount; i++) {
    const off = i * 32
    writeU32BE(payload, off + 0, dataCellsPerBlock)
    writeU32BE(payload, off + 4, gapCellsPerBlock)
    writeU32BE(payload, off + 8, 0) // gap offset (unused for gapType 0)
    writeU32BE(payload, off + 12, 0)
    writeU32BE(payload, off + 16, 1) // encoder = 1 (MFM)
    writeU32BE(payload, off + 20, 4) // flags = gapType 0 + dmb=1 (bit 2)
    writeU32BE(payload, off + 24, 0x00) // gap pattern byte
    writeU32BE(payload, off + 28, dataHeaderSize) // data stream offset
  }
  payload.set(streamParts, dataHeaderSize)

  const dataKey = 1
  const imge = makeTag('IMGE', 80, (b) => {
    writeU32BE(b, 12, 0) // cylinder 0
    writeU32BE(b, 16, 0) // head 0
    writeU32BE(b, 20, densityType)
    writeU32BE(b, 24, 1) // signalType = 1 (2us)
    writeU32BE(b, 28, Math.ceil(totalCells / 8))
    writeU32BE(b, 32, 0) // indexBytes
    writeU32BE(b, 36, 16) // indexCells (tests rotation!)
    writeU32BE(b, 40, dataCellsPerBlock * blockCount)
    writeU32BE(b, 44, gapCellsPerBlock * blockCount)
    writeU32BE(b, 48, totalCells)
    writeU32BE(b, 52, blockCount)
    writeU32BE(b, 56, 0) // process = 0
    writeU32BE(b, 60, includeWeak ? 1 : 0) // weakBits flag
    writeU32BE(b, 64, dataKey)
  })

  const dataTag = makeTag('DATA', 28, (b) => {
    writeU32BE(b, 12, payload.byteLength)
    writeU32BE(b, 16, payload.byteLength * 8)
    writeU32BE(b, 20, computeIpfCrc32(payload))
    writeU32BE(b, 24, dataKey)
  })

  const total =
    caps.byteLength + info.byteLength + imge.byteLength + dataTag.byteLength + payload.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of [caps, info, imge, dataTag, payload]) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

describe('ipf-decoder (clean-room IPF -> UAE-1ADF / FDI 2.0)', () => {
  it('recognizes valid CAPS/IPF headers and rejects non-IPF data', () => {
    const valid = buildSyntheticIpf()
    expect(isIpfBytes(valid)).toBe(true)
    expect(isIpfBytes(new Uint8Array([0x44, 0x4f, 0x53, 0x00]))).toBe(false)
    expect(() => decodeIpfImage(new Uint8Array([1, 2, 3, 4]))).toThrow(/CAPS\/IPF/)
  })

  it('decodes uniform-density IPF tracks with weak bits into valid UAE-1ADF', () => {
    const ipf = buildSyntheticIpf({ densityType: 2, blockCount: 4, includeWeak: true })
    const decoded = decodeIpfImage(ipf)

    expect(decoded.hasVariableTiming).toBe(false)
    expect(decoded.tracks).toHaveLength(1)
    expect(decoded.tracks[0]?.hasWeakBits).toBe(true)

    const converted = convertIpfToPlayableDisk(ipf, 'Turrican (Disk 1).ipf')
    expect(converted.format).toBe('uae-1adf')
    expect(converted.fileName).toBe('Turrican (Disk 1).adf')
    expect(strFromU8(converted.data.subarray(0, 8))).toBe('UAE-1ADF')

    // Track 0 has 3 revolutions for weak-bit variation (byte 14 = revolutions - 1 = 2)
    expect(converted.data[14]).toBe(2)
    expect(converted.data[15]).toBe(1) // raw MFM track
  })

  it('decodes Copylock variable-density IPF tracks into FDI 2.0 low-level pulse streams', () => {
    const ipf = buildSyntheticIpf({ densityType: 3, blockCount: 7, includeWeak: true })
    const decoded = decodeIpfImage(ipf)

    expect(decoded.hasVariableTiming).toBe(true)
    const track = decoded.tracks[0]
    expect(track).toBeDefined()
    if (!track) return

    // Confirm Copylock variable cell timings (1890 / 1990 / 2090 ns) were applied
    const uniqueTimings = new Set<number>()
    for (let i = 0; i < track.cells.length; i++) {
      uniqueTimings.add((track.cells[i] ?? 0) & 0x3fffffff)
    }
    expect(uniqueTimings.has(1890)).toBe(true)
    expect(uniqueTimings.has(1990)).toBe(true)
    expect(uniqueTimings.has(2090)).toBe(true)

    const converted = convertIpfToPlayableDisk(ipf, 'ShadowOfTheBeast.ipf')
    expect(converted.format).toBe('fdi2')
    expect(converted.fileName).toBe('ShadowOfTheBeast.fdi')
    expect(strFromU8(converted.data.subarray(0, 25))).toBe('Formatted Disk Image file')
    expect(converted.data[140]).toBe(2) // FDI v2
    expect(converted.data[141]).toBe(0)
    // Track 0 header byte has 0x80 low-level pulse flag
    expect((converted.data[152] ?? 0) & 0xc0).toBe(0x80)
  })

  it('supports direct FDI2 and UAE-1ADF encoders and converts multi-disk IPF ZIP archives', () => {
    const ipf1 = buildSyntheticIpf({ densityType: 2, blockCount: 3 })
    const ipf2 = buildSyntheticIpf({ densityType: 6, blockCount: 4 }) // Speedlock

    const directFdi = encodeDecodedIpfToFdi2(decodeIpfImage(ipf1))
    expect(strFromU8(directFdi.subarray(0, 25))).toBe('Formatted Disk Image file')
    const directAdf = encodeDecodedIpfToExtendedAdf(decodeIpfImage(ipf2))
    expect(strFromU8(directAdf.subarray(0, 8))).toBe('UAE-1ADF')

    const { bytes: zippedOut, convertedCount } = convertIpfEntriesInZip({
      'Game (Disk 1).ipf': ipf1,
      'Game (Disk 2).ipf': ipf2,
      'readme.txt': new TextEncoder().encode('notes'),
    })
    expect(convertedCount).toBe(2)
    const entries = unzipSync(zippedOut)
    expect(entries['Game (Disk 1).adf']).toBeDefined()
    expect(entries['Game (Disk 2).fdi']).toBeDefined()
    expect(entries['readme.txt']).toBeDefined()
  })

  it('rejects corrupted IPF CRC32 cleanly', () => {
    const corrupted = buildSyntheticIpf()
    corrupted[corrupted.byteLength - 1] ^= 0xff
    expect(() => decodeIpfImage(corrupted)).toThrow(/CRC32/)
  })
})
