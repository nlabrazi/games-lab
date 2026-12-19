import { describe, expect, it } from 'vitest'
import {
  detectSystemFromFileName,
  formatGameTitle,
  getSystemDefinition,
  SYSTEMS,
} from '../../app/data/systems'
import {
  compressPayload,
  computeRomFingerprint,
  computeSha256Hex,
  decompressPayload,
  formatBytes,
} from '../../app/utils/game-hash'

describe('systems registry', () => {
  it('detects supported console and DOS extensions accurately', () => {
    expect(detectSystemFromFileName('Super Mario World (USA).sfc')).toBe('snes')
    expect(detectSystemFromFileName('chrono_trigger.smc')).toBe('snes')
    expect(detectSystemFromFileName('Pokemon_Emerald.GBA')).toBe('gba')
    expect(detectSystemFromFileName('zelda.gbc')).toBe('gbc')
    expect(detectSystemFromFileName('tetris.gb')).toBe('gb')
    expect(detectSystemFromFileName('mario3.nes')).toBe('nes')
    expect(detectSystemFromFileName('sonic2.md')).toBe('megadrive')
    expect(detectSystemFromFileName('alexkidd.sms')).toBe('mastersystem')
    expect(detectSystemFromFileName('shinobi.gg')).toBe('gamegear')
    expect(detectSystemFromFileName('lands-of-lore.jsdos')).toBe('dos')
    expect(detectSystemFromFileName('readme.txt')).toBeNull()
  })

  it('cleans noisy ROM file names into readable titles', () => {
    expect(formatGameTitle('Super_Metroid_(Japan, USA) [!].sfc')).toBe('Super Metroid')
    expect(formatGameTitle('lands-of-lore.jsdos')).toBe('lands of lore')
    expect(formatGameTitle('(USA).gba')).toBe('(USA)')
  })

  it('exposes complete system metadata', () => {
    expect(SYSTEMS.length).toBeGreaterThanOrEqual(9)
    const snes = getSystemDefinition('snes')
    expect(snes.coreName).toBe('snes9x')
    expect(snes.engine).toBe('libretro')
    expect(getSystemDefinition('dos').engine).toBe('jsdos')
  })
})

describe('game-hash & compression helpers', () => {
  it('computes deterministic SHA-256 hashes and ROM fingerprints', async () => {
    const bytes = new TextEncoder().encode('retro-rom-bytes-v2')
    const h1 = await computeSha256Hex(bytes)
    const h2 = await computeSha256Hex(bytes)
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[a-f0-9]{64}$/)

    const blob = new Blob([bytes])
    const fp = await computeRomFingerprint(blob)
    expect(fp).toBe(h1)
  })

  it('compresses and decompresses repetitive payloads cleanly', async () => {
    const repetitive = new Uint8Array(4096)
    repetitive.fill(42)
    const { payload, encoding } = await compressPayload(repetitive)
    const restored = await decompressPayload(payload, encoding)
    expect(restored).toEqual(repetitive)
  })

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 o')
    expect(formatBytes(512)).toBe('512 o')
    expect(formatBytes(2048)).toBe('2.0 Ko')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 Mo')
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.50 Go')
  })
})
