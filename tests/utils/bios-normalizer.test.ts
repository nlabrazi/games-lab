import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  computeMd5Hex,
  identifyKnownBios,
  KNOWN_BIOS_SIGNATURES,
  normalizeLocalBiosPayload,
} from '../../shared/utils/bios-normalizer'

const encoder = new TextEncoder()

describe('bios-normalizer (RFC 1321 MD5 & canonical Libretro mapping)', () => {
  it('matches Node crypto MD5 across standard RFC 1321 test vectors and binary payloads', () => {
    const samples = [
      '',
      'a',
      'abc',
      'message digest',
      'abcdefghijklmnopqrstuvwxyz',
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
      '1234567890'.repeat(8),
    ]

    for (const sample of samples) {
      const bytes = encoder.encode(sample)
      const expected = createHash('md5').update(bytes).digest('hex')
      expect(computeMd5Hex(bytes)).toBe(expected)
    }

    const binary = new Uint8Array(1024)
    for (let i = 0; i < binary.length; i++) binary[i] = (i * 73 + 19) & 0xff
    expect(computeMd5Hex(binary)).toBe(createHash('md5').update(binary).digest('hex'))
  })

  it('matches direct MD5, de-doubles mirrored 512 KB Kickstarts, and strips 512-byte PCE headers', () => {
    const payload256k = new Uint8Array(262_144)
    for (let i = 0; i < payload256k.length; i++) payload256k[i] = (i * 31 + 7) & 0xff
    const payloadMd5 = computeMd5Hex(payload256k)

    const syntheticSigs = [
      {
        systemId: 'amiga' as const,
        canonicalFileName: 'kick34005.A500',
        label: 'Synthetic Kickstart 1.3',
        md5: payloadMd5,
        expectedSizeBytes: 262_144,
      },
    ]

    // Direct match
    const direct = identifyKnownBios('Kickstart 1.3.rom', payload256k, undefined, syntheticSigs)
    expect(direct?.canonicalFileName).toBe('kick34005.A500')
    expect(direct?.transformed).toBe('none')
    expect(direct?.bytes.byteLength).toBe(262_144)

    // Doubled 512 KB mirrored dump -> stripped to 256 KB
    const doubled512k = new Uint8Array(524_288)
    doubled512k.set(payload256k, 0)
    doubled512k.set(payload256k, 262_144)
    const dedoubled = identifyKnownBios('Kickstart 1.3.rom', doubled512k, 'amiga', syntheticSigs)
    expect(dedoubled?.canonicalFileName).toBe('kick34005.A500')
    expect(dedoubled?.transformed).toBe('dedoubled-256k')
    expect(dedoubled?.bytes.byteLength).toBe(262_144)
    expect(dedoubled?.md5).toBe(payloadMd5)

    // Non-mirrored 512 KB dump does not trigger de-doubling
    const nonMirrored = new Uint8Array(doubled512k)
    nonMirrored[524_287] ^= 0xff
    expect(identifyKnownBios('Kickstart 1.3.rom', nonMirrored, 'amiga', syntheticSigs)).toBeNull()

    // 512-byte copier header (262,656 B -> 262,144 B)
    const pceHeadered = new Uint8Array(262_656)
    pceHeadered.fill(0xaa, 0, 512)
    pceHeadered.set(payload256k, 512)
    const pceSigs = [
      {
        systemId: 'pce' as const,
        canonicalFileName: 'syscard3.pce',
        label: 'Synthetic PCE SysCard 3',
        md5: payloadMd5,
        expectedSizeBytes: 262_144,
      },
    ]
    const stripped = identifyKnownBios('CD-ROM System V3.00.pce', pceHeadered, 'pce', pceSigs)
    expect(stripped?.canonicalFileName).toBe('syscard3.pce')
    expect(stripped?.transformed).toBe('stripped-512b-header')
    expect(stripped?.bytes.byteLength).toBe(262_144)
  })

  it('recognizes canonical FBNeo arcade BIOS ZIPs only with valid ZIP magic', () => {
    const fakeZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])
    const found = identifyKnownBios('NEOGEO.ZIP', fakeZip)
    expect(found).not.toBeNull()
    expect(found?.systemId).toBe('arcade')
    expect(found?.canonicalFileName).toBe('neogeo.zip')
    expect(found?.transformed).toBe('none')

    // Rejects mismatched system filter
    expect(identifyKnownBios('neogeo.zip', fakeZip, 'ps1')).toBeNull()

    // Rejects non-ZIP content masquerading as neogeo.zip
    expect(identifyKnownBios('neogeo.zip', encoder.encode('not-a-zip'))).toBeNull()

    // Rejects arbitrary unrecognized files
    expect(identifyKnownBios('secret.env', encoder.encode('SECRET=123'))).toBeNull()
    expect(identifyKnownBios('empty.bin', new Uint8Array(0))).toBeNull()
  })

  it('preserves unrecognized local BIOS payloads while keeping the sanitized filename', () => {
    const customBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef])
    const result = normalizeLocalBiosPayload('amiga', 'rom.key', customBytes)
    expect(result.fileName).toBe('rom.key')
    expect(result.bytes).toBe(customBytes)
    expect(result.recognizedLabel).toBeUndefined()
    expect(result.transformed).toBe('none')
  })

  it('contains unique MD5 signatures for core Libretro BIOS targets', () => {
    const md5s = KNOWN_BIOS_SIGNATURES.map((s) => s.md5)
    expect(new Set(md5s).size).toBe(md5s.length)
    expect(KNOWN_BIOS_SIGNATURES.some((s) => s.canonicalFileName === 'kick34005.A500')).toBe(true)
    expect(KNOWN_BIOS_SIGNATURES.some((s) => s.canonicalFileName === 'kick40063.A600')).toBe(true)
    expect(KNOWN_BIOS_SIGNATURES.some((s) => s.canonicalFileName === 'scph5501.bin')).toBe(true)
    expect(KNOWN_BIOS_SIGNATURES.some((s) => s.canonicalFileName === 'lynxboot.img')).toBe(true)
    expect(KNOWN_BIOS_SIGNATURES.some((s) => s.canonicalFileName === 'syscard3.pce')).toBe(true)
  })
})
