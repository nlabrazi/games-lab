import type { SystemId } from './systems'

export interface KnownBiosSignature {
  systemId: SystemId
  canonicalFileName: string
  label: string
  md5: string
  expectedSizeBytes: number
  /** Higher priority wins when multiple files map to the same canonical BIOS. */
  priority?: number
}

export interface IdentifiedBios {
  systemId: SystemId
  canonicalFileName: string
  label: string
  md5: string
  bytes: Uint8Array
  transformed: 'none' | 'dedoubled-256k' | 'stripped-512b-header'
}

// Known official Libretro BIOS signatures (MD5 of the canonical binary payload).
export const KNOWN_BIOS_SIGNATURES: readonly KnownBiosSignature[] = [
  // Commodore Amiga (PUAE)
  {
    systemId: 'amiga',
    canonicalFileName: 'kick34005.A500',
    label: 'Kickstart 1.3 (Amiga 500)',
    md5: '82a21c1890cae844b3df741f2762d48d',
    expectedSizeBytes: 262_144,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick33180.A500',
    label: 'Kickstart 1.2 (Amiga 500)',
    md5: '85ad74194e87c08904327de1a9443b7a',
    expectedSizeBytes: 262_144,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick37175.A500',
    label: 'Kickstart 2.04 (Amiga 500+)',
    md5: 'dc10d7bdd1b6f450773dfb558477c230',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick37350.A600',
    label: 'Kickstart 2.05 (Amiga 600)',
    md5: '465646c9b6729f77eea5314d1f057951',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick40063.A600',
    label: 'Kickstart 3.1 (Amiga 600/2000)',
    md5: 'e40a5dfb3d017ba8779faba30cbd1c8e',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick40068.A1200',
    label: 'Kickstart 3.1 (Amiga 1200)',
    md5: '646773759326fbac3b2311fd8c8793ee',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick40068.A4000',
    label: 'Kickstart 3.1 (Amiga 4000)',
    md5: '9bdedde6a4f33555b4a270c8ca53297d',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick40060.CD32',
    label: 'Kickstart 3.1 (Amiga CD32)',
    md5: '5f8924d013dd57a89cf349f4cdedc6b1',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'amiga',
    canonicalFileName: 'kick40060.CD32.ext',
    label: 'Extended ROM (Amiga CD32)',
    md5: 'bb72565701b1b6faece07d68ea5da639',
    expectedSizeBytes: 524_288,
  },

  // PlayStation 1 (PCSX ReARMed)
  {
    systemId: 'ps1',
    canonicalFileName: 'scph5500.bin',
    label: 'PlayStation BIOS JP (SCPH-5500)',
    md5: '8dd7d5296a650fac7319bce665a6a53c',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'ps1',
    canonicalFileName: 'scph5501.bin',
    label: 'PlayStation BIOS US (SCPH-5501)',
    md5: '490f666e1afb15b7362b406ed1cea246',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'ps1',
    canonicalFileName: 'scph5502.bin',
    label: 'PlayStation BIOS EU (SCPH-5502)',
    md5: '32736f17079d0b2b7024407c39bd3050',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'ps1',
    canonicalFileName: 'scph1001.bin',
    label: 'PlayStation BIOS US (SCPH-1001)',
    md5: '924e392ed05558ffdb115408c263dccf',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'ps1',
    canonicalFileName: 'scph101.bin',
    label: 'PSone BIOS US (SCPH-101)',
    md5: '6e3735ff4c7dc899ee98981385f6f3d0',
    expectedSizeBytes: 524_288,
  },
  {
    systemId: 'ps1',
    canonicalFileName: 'PSXONPSP660.bin',
    label: 'PlayStation PSP BIOS (6.60)',
    md5: 'c53ca5908936d412331790f4426c6c33',
    expectedSizeBytes: 524_288,
  },

  // Atari Lynx (Handy)
  {
    systemId: 'lynx',
    canonicalFileName: 'lynxboot.img',
    label: 'Atari Lynx Boot ROM',
    md5: 'fcd403db69f54290b51035d82f835e7b',
    expectedSizeBytes: 512,
  },

  // PC Engine CD-ROM (Mednafen PCE Fast)
  {
    systemId: 'pce',
    canonicalFileName: 'syscard3.pce',
    label: 'PC Engine Super CD-ROM² System Card 3.0',
    md5: '38179df8f4ac870017db21ebcbf53114',
    expectedSizeBytes: 262_144,
  },

  // Game Boy / GBC / GBA (optional official boot ROMs)
  {
    systemId: 'gb',
    canonicalFileName: 'gb_bios.bin',
    label: 'Game Boy Boot ROM',
    md5: '32fbbd84168d3482956eb3c5051637f5',
    expectedSizeBytes: 256,
  },
  {
    systemId: 'gbc',
    canonicalFileName: 'gbc_bios.bin',
    label: 'Game Boy Color Boot ROM',
    md5: 'dbfce9db9deaa2567f6a84fde55f9680',
    expectedSizeBytes: 2_304,
  },
  {
    systemId: 'gba',
    canonicalFileName: 'gba_bios.bin',
    label: 'Game Boy Advance BIOS',
    md5: 'a860e8c0b6d573d191e4ec7db1b1e4f6',
    expectedSizeBytes: 16_384,
  },

  // Game Gear (optional official boot ROM)
  {
    systemId: 'gamegear',
    canonicalFileName: 'bios.gg',
    label: 'Game Gear Boot ROM',
    md5: '672e104c3be3a238301aceffc3b23fd6',
    expectedSizeBytes: 1_024,
  },
] as const

const SIGNATURE_BY_MD5 = new Map<string, KnownBiosSignature>(
  KNOWN_BIOS_SIGNATURES.map((sig) => [sig.md5, sig]),
)

// Canonical ZIP BIOS archives accepted by FBNeo (Arcade / Neo Geo).
const ARCADE_BIOS_ZIPS: Readonly<Record<string, string>> = {
  'neogeo.zip': 'Neo Geo MVS/AES BIOS',
  'pgm.zip': 'IGS PGM Arcade BIOS',
  'skns.zip': 'Super Kaneko Nova System BIOS',
  'qsound.zip': 'Capcom QSound DSP BIOS',
  'cchip.zip': 'Taito C-Chip BIOS',
  'decocass.zip': 'DECO Cassette System BIOS',
  'isgsm.zip': 'ISG Selection Master BIOS',
  'midssio.zip': 'Midway SSIO Sound BIOS',
  'namcoc69.zip': 'Namco C69 MCU BIOS',
  'namcoc70.zip': 'Namco C70 MCU BIOS',
  'namcoc75.zip': 'Namco C75 MCU BIOS',
  'ym2608.zip': 'Yamaha YM2608 Rhythm ROM',
}

const MAX_ARCADE_BIOS_ZIP_BYTES = 10 * 1024 * 1024

const CANDIDATE_BINARY_SIZES = new Set<number>([
  ...KNOWN_BIOS_SIGNATURES.map((sig) => sig.expectedSizeBytes),
  524_288, // Mirrored 2x 256 KB Kickstart dumps
  262_656, // 256 KB PCE System Card + 512-byte copier header
])

export const isCandidateBiosFile = (fileName: string, sizeBytes: number): boolean => {
  if (sizeBytes <= 0) return false
  const lower = (fileName.split(/[/\\]/).pop() ?? fileName).trim().toLowerCase()
  if (ARCADE_BIOS_ZIPS[lower]) {
    return sizeBytes <= MAX_ARCADE_BIOS_ZIP_BYTES
  }
  return CANDIDATE_BINARY_SIZES.has(sizeBytes)
}

// Pure-TypeScript RFC 1321 MD5 implementation (works identically in Browser & Node.js).
const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
  20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
  10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
] as const

const MD5_K = new Uint32Array(64)
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
}

const leftRotate = (value: number, bits: number): number =>
  ((value << bits) | (value >>> (32 - bits))) >>> 0

const toLittleEndianHex = (word: number): string => {
  let hex = ''
  for (let i = 0; i < 4; i++) {
    hex += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0')
  }
  return hex
}

export const computeMd5Hex = (bytes: Uint8Array): string => {
  const len = bytes.byteLength
  const paddedLen = (((len + 8) >>> 6) + 1) << 6
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[len] = 0x80

  const bitLenLow = (len * 8) >>> 0
  const bitLenHigh = Math.floor((len * 8) / 0x100000000) >>> 0
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, bitLenLow, true)
  view.setUint32(paddedLen - 4, bitLenHigh, true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476

  const words = new Uint32Array(16)

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      words[j] = view.getUint32(offset + j * 4, true)
    }

    let a = a0
    let b = b0
    let c = c0
    let d = d0

    for (let i = 0; i < 64; i++) {
      let f = 0
      let g = 0
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) % 16
      }

      const temp = d
      d = c
      c = b
      const sum = (a + f + (MD5_K[i] ?? 0) + (words[g] ?? 0)) >>> 0
      b = (b + leftRotate(sum, MD5_SHIFTS[i] ?? 0)) >>> 0
      a = temp
    }

    a0 = (a0 + a) >>> 0
    b0 = (b0 + b) >>> 0
    c0 = (c0 + c) >>> 0
    d0 = (d0 + d) >>> 0
  }

  return `${toLittleEndianHex(a0)}${toLittleEndianHex(b0)}${toLittleEndianHex(c0)}${toLittleEndianHex(d0)}`
}

const isZipMagic = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04

const isMirrored512kDump = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength !== 524_288) return false
  for (let i = 0; i < 262_144; i++) {
    if (bytes[i] !== bytes[i + 262_144]) return false
  }
  return true
}

/**
 * Strictly identifies a known Libretro BIOS file by MD5 (with automatic de-doubling
 * of mirrored 512 KB Kickstart dumps and 512-byte PCE copier header stripping)
 * or by canonical FBNeo arcade BIOS ZIP allowlist.
 *
 * Returns null for unrecognized files so server-side scanning never exposes arbitrary data.
 */
export const identifyKnownBios = (
  rawFileName: string,
  bytes: Uint8Array,
  expectedSystemId?: SystemId,
  signatures: readonly KnownBiosSignature[] = KNOWN_BIOS_SIGNATURES,
): IdentifiedBios | null => {
  if (bytes.byteLength === 0) return null

  const signatureMap =
    signatures === KNOWN_BIOS_SIGNATURES
      ? SIGNATURE_BY_MD5
      : new Map(signatures.map((sig) => [sig.md5, sig]))

  const baseName = rawFileName.split(/[/\\]/).pop()?.trim() ?? ''
  const lowerName = baseName.toLowerCase()

  // 1. Canonical FBNeo arcade ZIP BIOS allowlist (verified ZIP header)
  const arcadeLabel = ARCADE_BIOS_ZIPS[lowerName]
  if (arcadeLabel && isZipMagic(bytes)) {
    if (expectedSystemId && expectedSystemId !== 'arcade') {
      return null
    }
    return {
      systemId: 'arcade',
      canonicalFileName: lowerName,
      label: arcadeLabel,
      md5: computeMd5Hex(bytes),
      bytes,
      transformed: 'none',
    }
  }

  // 2. Direct MD5 match against known official BIOS signatures
  const directMd5 = computeMd5Hex(bytes)
  const directMatch = signatureMap.get(directMd5)
  if (directMatch && (!expectedSystemId || directMatch.systemId === expectedSystemId)) {
    return {
      systemId: directMatch.systemId,
      canonicalFileName: directMatch.canonicalFileName,
      label: directMatch.label,
      md5: directMd5,
      bytes,
      transformed: 'none',
    }
  }

  // 3. Doubled 512 KB Amiga Kickstart ROMs (2x identical 256 KB halves -> 256 KB canonical)
  if (isMirrored512kDump(bytes)) {
    const firstHalf = bytes.slice(0, 262_144)
    const halfMd5 = computeMd5Hex(firstHalf)
    const halfMatch = signatureMap.get(halfMd5)
    if (
      halfMatch &&
      halfMatch.expectedSizeBytes === 262_144 &&
      (!expectedSystemId || halfMatch.systemId === expectedSystemId)
    ) {
      return {
        systemId: halfMatch.systemId,
        canonicalFileName: halfMatch.canonicalFileName,
        label: halfMatch.label,
        md5: halfMd5,
        bytes: firstHalf,
        transformed: 'dedoubled-256k',
      }
    }
  }

  // 4. 512-byte copier header on PC Engine System Card 3 (262,656 B -> 262,144 B)
  if (bytes.byteLength === 262_656) {
    const stripped = bytes.slice(512)
    const strippedMd5 = computeMd5Hex(stripped)
    const strippedMatch = signatureMap.get(strippedMd5)
    if (
      strippedMatch &&
      strippedMatch.expectedSizeBytes === 262_144 &&
      (!expectedSystemId || strippedMatch.systemId === expectedSystemId)
    ) {
      return {
        systemId: strippedMatch.systemId,
        canonicalFileName: strippedMatch.canonicalFileName,
        label: strippedMatch.label,
        md5: strippedMd5,
        bytes: stripped,
        transformed: 'stripped-512b-header',
      }
    }
  }

  return null
}

/**
 * Normalizes a user-supplied local BIOS file for OPFS storage:
 * - If recognized by MD5 (or arcade allowlist), renames to canonical Libretro filename
 *   and applies de-doubling / copier-header stripping automatically.
 * - Otherwise preserves the sanitized filename and original bytes (e.g. rom.key, custom BIOS).
 */
export const normalizeLocalBiosPayload = (
  systemId: SystemId,
  sanitizedFileName: string,
  bytes: Uint8Array,
): {
  fileName: string
  bytes: Uint8Array
  recognizedLabel?: string
  transformed: IdentifiedBios['transformed']
} => {
  const identified = identifyKnownBios(sanitizedFileName, bytes, systemId)
  if (identified) {
    return {
      fileName: identified.canonicalFileName,
      bytes: identified.bytes,
      recognizedLabel: identified.label,
      transformed: identified.transformed,
    }
  }

  return {
    fileName: sanitizedFileName,
    bytes,
    transformed: 'none',
  }
}
