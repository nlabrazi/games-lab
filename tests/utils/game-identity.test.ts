import { describe, expect, it } from 'vitest'
import type { CloudLibraryEntry } from '../../app/types/emulator'
import {
  computeTitleMatchScore,
  findExactCloudAliasMatch,
  findSuggestedCloudMatches,
  normalizeMatchSlug,
  resolveSaveKey,
} from '../../app/utils/game-identity'

const HASH_PC = 'a'.repeat(64)
const HASH_MOBILE = 'b'.repeat(64)
const HASH_OTHER = 'c'.repeat(64)

const cloudEntries: CloudLibraryEntry[] = [
  {
    gameHash: HASH_PC,
    linkedHashes: [HASH_MOBILE],
    title: 'Lands of Lore: The Throne of Chaos',
    systemId: 'dos',
    fileName: 'lands-of-lore.jsdos',
    sizeBytes: 12_000_000,
    favorite: true,
    addedAt: '2026-12-20T10:00:00.000Z',
    lastPlayedAt: '2026-12-25T10:00:00.000Z',
    playTimeSeconds: 1800,
    updatedAt: '2026-12-25T10:00:00.000Z',
    cloudSaveSlots: ['dos'],
  },
  {
    gameHash: HASH_OTHER,
    title: 'Super Mario World',
    systemId: 'snes',
    fileName: 'SMW.sfc',
    sizeBytes: 512_000,
    favorite: false,
    addedAt: '2026-12-20T10:00:00.000Z',
    lastPlayedAt: null,
    playTimeSeconds: 0,
    updatedAt: '2026-12-20T10:00:00.000Z',
  },
]

describe('game-identity cross-device saveKey matching', () => {
  it('resolves saveKey when linked and falls back to local gameHash otherwise', () => {
    expect(resolveSaveKey({ gameHash: HASH_MOBILE, saveKey: HASH_PC })).toBe(HASH_PC)
    expect(resolveSaveKey({ gameHash: HASH_MOBILE })).toBe(HASH_MOBILE)
    expect(resolveSaveKey({ gameHash: HASH_MOBILE, saveKey: '   ' })).toBe(HASH_MOBILE)
  })

  it('normalizes titles by stripping regions, brackets, diacritics, and punctuation', () => {
    expect(normalizeMatchSlug('Lands of Lore (FR) [CD-ROM]')).toBe('lands of lore')
    expect(normalizeMatchSlug("L'Épopée de Zelda: A Link to the Past (USA)")).toBe(
      'l epopee de zelda a link to the past',
    )
  })

  it('scores exact, subtitle-prefix, and token-overlap matches accurately', () => {
    expect(computeTitleMatchScore('Lands of Lore', 'Lands of Lore: The Throne of Chaos')).toBe(88)
    expect(computeTitleMatchScore('Super Mario World (EU)', 'Super Mario World (USA)')).toBe(100)
    expect(computeTitleMatchScore('Doom', 'Lands of Lore')).toBe(0)
  })

  it('finds exact cloud alias matches by primary hash or linkedHashes', () => {
    expect(findExactCloudAliasMatch(HASH_PC, cloudEntries)?.gameHash).toBe(HASH_PC)
    expect(findExactCloudAliasMatch(HASH_MOBILE, cloudEntries)?.gameHash).toBe(HASH_PC)
    expect(findExactCloudAliasMatch('d'.repeat(64), cloudEntries)).toBeNull()
  })

  it('suggests same-system cloud games with matching title and excludes already-linked or other systems', () => {
    const newZipHash = 'd'.repeat(64)
    const matches = findSuggestedCloudMatches(
      {
        gameHash: newZipHash,
        title: 'Lands of Lore',
        systemId: 'dos',
      },
      cloudEntries,
    )
    expect(matches).toHaveLength(1)
    expect(matches[0]?.gameHash).toBe(HASH_PC)

    // Wrong system does not match
    expect(
      findSuggestedCloudMatches(
        { gameHash: newZipHash, title: 'Lands of Lore', systemId: 'amiga' },
        cloudEntries,
      ),
    ).toHaveLength(0)

    // Already linked via saveKey does not re-suggest
    expect(
      findSuggestedCloudMatches(
        { gameHash: newZipHash, saveKey: HASH_PC, title: 'Lands of Lore', systemId: 'dos' },
        cloudEntries,
      ),
    ).toHaveLength(0)
  })
})
