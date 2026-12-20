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
    expect(detectSystemFromFileName('knuckles.32x')).toBe('sega32x')
    expect(detectSystemFromFileName('metal-gear-solid.chd')).toBe('ps1')
    expect(detectSystemFromFileName('ff7.pbp')).toBe('ps1')
    expect(detectSystemFromFileName('rayman.cue')).toBe('ps1')
    expect(detectSystemFromFileName('bomberman.pce')).toBe('pce')
    expect(detectSystemFromFileName('metal-slug.ngc')).toBe('ngp')
    expect(detectSystemFromFileName('ff1.wsc')).toBe('wswan')
    expect(detectSystemFromFileName('california.lnx')).toBe('lynx')
    expect(detectSystemFromFileName('Turrican (Europe).adf')).toBe('amiga')
    expect(detectSystemFromFileName('ShadowOfTheBeast.lha')).toBe('amiga')
    expect(detectSystemFromFileName('Lemmings.hdf')).toBe('amiga')
    expect(detectSystemFromFileName('AnotherWorld.dms')).toBe('amiga')
    expect(detectSystemFromFileName('copy-protected.ipf')).toBe('amiga')
    expect(detectSystemFromFileName('lands-of-lore.jsdos')).toBe('dos')
    expect(detectSystemFromFileName('readme.txt')).toBeNull()
  })

  it('cleans noisy ROM file names into readable titles', () => {
    expect(formatGameTitle('Super_Metroid_(Japan, USA) [!].sfc')).toBe('Super Metroid')
    expect(formatGameTitle('lands-of-lore.jsdos')).toBe('lands of lore')
    expect(formatGameTitle('(USA).gba')).toBe('(USA)')
  })

  it('exposes complete system metadata', () => {
    expect(SYSTEMS.length).toBe(17)
    const snes = getSystemDefinition('snes')
    expect(snes.coreName).toBe('snes9x')
    expect(snes.engine).toBe('libretro')
    const ps1 = getSystemDefinition('ps1')
    expect(ps1.coreName).toBe('pcsx_rearmed')
    expect(ps1.gamepadLayout).toBe('ps1-10')
    expect(ps1.biosSpec?.examples).toContain('scph5501.bin')
    expect(getSystemDefinition('arcade').coreName).toBe('fbneo')
    const amiga = getSystemDefinition('amiga')
    expect(amiga.coreName).toBe('puae')
    expect(amiga.coreSource).toBe('emulatorjs')
    expect(amiga.biosSpec?.examples).toContain('kick34005.A500')
    expect(amiga.coreOptions?.puae_model).toBe('auto')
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
