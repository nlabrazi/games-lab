import { describe, expect, it } from 'vitest'
import {
  buildLibretroBoxartCandidates,
  getMonogram,
  sanitizeLibretroName,
} from '../../app/utils/cover-art'

describe('cover-art helpers', () => {
  it('sanitizes special characters according to Libretro thumbnail naming rules', () => {
    expect(sanitizeLibretroName('Zelda: A Link & Past?')).toBe('Zelda_ A Link _ Past_')
  })

  it('builds prioritized Libretro Named_Boxarts URL candidates', () => {
    const urls = buildLibretroBoxartCandidates(
      'gba',
      'Pokemon - Emerald Version (USA, Europe).gba',
      'Pokemon Emerald Version',
    )
    expect(urls[0]).toBe(
      'https://thumbnails.libretro.com/Nintendo%20-%20Game%20Boy%20Advance/Named_Boxarts/Pokemon%20-%20Emerald%20Version%20(USA%2C%20Europe).png',
    )
    expect(urls).toContain(
      'https://thumbnails.libretro.com/Nintendo%20-%20Game%20Boy%20Advance/Named_Boxarts/Pokemon%20Emerald%20Version%20(USA).png',
    )

    const dosUrls = buildLibretroBoxartCandidates('dos', 'doom.jsdos', 'Doom')
    expect(dosUrls).toContain('https://thumbnails.libretro.com/DOS/Named_Boxarts/Doom.png')

    const amigaUrls = buildLibretroBoxartCandidates('amiga', 'Turrican (Europe).adf', 'Turrican')
    expect(amigaUrls).toContain(
      'https://thumbnails.libretro.com/Commodore%20-%20Amiga/Named_Boxarts/Turrican.png',
    )
  })

  it('creates clean monograms for generated cartridge cover fallbacks', () => {
    expect(getMonogram('Super Mario World')).toBe('SMW')
    expect(getMonogram('Metroid')).toBe('MET')
    expect(getMonogram('   ')).toBe('GL')
  })
})
