import type { CloudLibraryEntry, LibraryGame } from '~/types/emulator'

export const resolveSaveKey = (game: Pick<LibraryGame, 'gameHash' | 'saveKey'>): string =>
  game.saveKey?.trim() || game.gameHash

const STOP_WORDS = new Set(['the', 'of', 'and', 'de', 'du', 'la', 'le', 'les', 'des', 'a', 'an'])

export const normalizeMatchSlug = (title: string): string =>
  title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const extractSignificantTokens = (slug: string): string[] =>
  slug.split(' ').filter((token) => token.length >= 2 && !STOP_WORDS.has(token))

export const computeTitleMatchScore = (aTitle: string, bTitle: string): number => {
  const slugA = normalizeMatchSlug(aTitle)
  const slugB = normalizeMatchSlug(bTitle)
  if (!slugA || !slugB) return 0
  if (slugA === slugB) return 100

  // Handle subtitle prefix match: "lands of lore" vs "lands of lore the throne of chaos"
  const shorter = slugA.length <= slugB.length ? slugA : slugB
  const longer = slugA.length <= slugB.length ? slugB : slugA
  if (shorter.length >= 5 && longer.startsWith(`${shorter} `)) {
    return 88
  }

  const tokensA = new Set(extractSignificantTokens(slugA))
  const tokensB = new Set(extractSignificantTokens(slugB))
  if (tokensA.size === 0 || tokensB.size === 0) return 0

  let intersection = 0
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection += 1
  }
  if (intersection === 0) return 0

  const minSize = Math.min(tokensA.size, tokensB.size)
  const unionSize = tokensA.size + tokensB.size - intersection
  const jaccard = intersection / unionSize
  const containment = intersection / minSize

  if (minSize >= 2 && containment >= 0.8) {
    return Math.round(70 + jaccard * 20)
  }
  if (jaccard >= 0.6) {
    return Math.round(jaccard * 85)
  }
  return 0
}

export const findExactCloudAliasMatch = (
  fileHash: string,
  cloudEntries: readonly CloudLibraryEntry[],
): CloudLibraryEntry | null => {
  const cleanHash = fileHash.trim().toLowerCase()
  for (const entry of cloudEntries) {
    if (entry.gameHash === cleanHash) return entry
    if (entry.linkedHashes?.includes(cleanHash)) return entry
  }
  return null
}

export const findSuggestedCloudMatches = (
  localGame: Pick<LibraryGame, 'gameHash' | 'saveKey' | 'title' | 'systemId'>,
  cloudEntries: readonly CloudLibraryEntry[],
  limit = 3,
): CloudLibraryEntry[] => {
  const activeKey = resolveSaveKey(localGame)
  const scored = cloudEntries
    .filter(
      (entry) =>
        entry.systemId === localGame.systemId &&
        entry.gameHash !== activeKey &&
        entry.gameHash !== localGame.gameHash &&
        !entry.linkedHashes?.includes(localGame.gameHash),
    )
    .map((entry) => {
      const titleScore = computeTitleMatchScore(localGame.title, entry.title)
      const saveBonus = (entry.cloudSaveSlots?.length ?? 0) > 0 ? 10 : 0
      return { entry, titleScore, total: titleScore + saveBonus }
    })
    .filter((item) => item.titleScore >= 60)
    .sort((a, b) => b.total - a.total)

  return scored.slice(0, limit).map((item) => item.entry)
}
