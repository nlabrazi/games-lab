import type {
  DosCustomShortcut,
  LibraryGame,
  StorageUsageEstimate,
  SystemId,
} from '~/types/emulator'
import {
  deleteLibraryGame,
  getStorageUsageEstimate,
  importRomFile,
  listLibraryGames,
  updateLibraryGame,
} from '~/utils/rom-storage'

export interface ImportBatchResult {
  imported: LibraryGame[]
  errors: Array<{ fileName: string; message: string }>
}

interface GameInfoApiResponse {
  found: boolean
  description: string
  thumbnailUrl?: string
}

const LEGACY_SYSTEM_BLURB_PATTERNS = [
  'mGBA avec gâchettes',
  'Snes9x — pad',
  'FCEUmm — jouable',
  'Genesis Plus GX',
  'sauvegarde SRAM et Save States rapides inclus',
  'mode portrait tactile sur smartphone',
  'pad 6 boutons',
  'format compact taillé pour le jeu sur smartphone',
  'Archive PC MS-DOS (.jsdos) avec sauvegarde disque persistante',
]

export const isLegacySystemBlurb = (description?: string): boolean => {
  if (!description) return false
  return LEGACY_SYSTEM_BLURB_PATTERNS.some((pattern) => description.includes(pattern))
}

export const fetchGameInfoFromApi = async (
  title: string,
  systemId: SystemId,
): Promise<GameInfoApiResponse> => {
  const params = new URLSearchParams({ title, system: systemId })
  const response = await fetch(`/api/game-info?${params.toString()}`)
  if (!response.ok) {
    return { found: false, description: '' }
  }
  return (await response.json()) as GameInfoApiResponse
}

export const useLibrary = () => {
  const games = useState<LibraryGame[]>('library-games', () => [])
  const isLoading = useState<boolean>('library-loading', () => false)
  const isImporting = useState<boolean>('library-importing', () => false)
  const storageInfo = useState<StorageUsageEstimate>('library-storage', () => ({
    usageBytes: 0,
    quotaBytes: 0,
    libraryBytes: 0,
    persisted: false,
  }))

  const enrichSingleGame = async (game: LibraryGame): Promise<void> => {
    try {
      const info = await fetchGameInfoFromApi(game.title, game.systemId)
      const nextDescription = info.found
        ? info.description
        : isLegacySystemBlurb(game.description)
          ? ''
          : (game.description ?? '')

      await updateLibraryGame(game.gameHash, {
        description: nextDescription,
        descriptionChecked: true,
        fallbackCoverUrl: info.thumbnailUrl ?? game.fallbackCoverUrl,
      })
    } catch {
      if (isLegacySystemBlurb(game.description)) {
        await updateLibraryGame(game.gameHash, { description: '' }).catch(() => undefined)
      }
    }
  }

  const refreshLibrary = async () => {
    if (import.meta.server) return
    isLoading.value = true
    try {
      const [items, estimate] = await Promise.all([listLibraryGames(), getStorageUsageEstimate()])
      games.value = items
      storageInfo.value = estimate

      // Clean legacy emulator blurbs and lazily enrich missing real game descriptions
      const needsEnrichment = items.filter(
        (game) =>
          isLegacySystemBlurb(game.description) ||
          (!game.description?.trim() && !game.descriptionChecked),
      )

      if (needsEnrichment.length > 0) {
        void Promise.all(needsEnrichment.map((game) => enrichSingleGame(game))).then(async () => {
          games.value = await listLibraryGames()
        })
      }
    } finally {
      isLoading.value = false
    }
  }

  const importFiles = async (
    files: FileList | File[],
    forcedSystemId?: SystemId,
  ): Promise<ImportBatchResult> => {
    isImporting.value = true
    const imported: LibraryGame[] = []
    const errors: Array<{ fileName: string; message: string }> = []

    try {
      for (const file of Array.from(files)) {
        try {
          const game = await importRomFile(file, forcedSystemId)
          imported.push(game)
        } catch (error) {
          errors.push({
            fileName: file.name,
            message: error instanceof Error ? error.message : 'Erreur lors de import.',
          })
        }
      }
      await refreshLibrary()
      return { imported, errors }
    } finally {
      isImporting.value = false
    }
  }

  const toggleFavorite = async (gameHash: string) => {
    const current = games.value.find((game) => game.gameHash === gameHash)
    if (!current) return
    await updateLibraryGame(gameHash, { favorite: !current.favorite })
    await refreshLibrary()
  }

  const renameGame = async (gameHash: string, newTitle: string) => {
    await updateLibraryGame(gameHash, { title: newTitle })
    await refreshLibrary()
  }

  const updateGameDetails = async (
    gameHash: string,
    details: {
      title: string
      description: string
      coverUrl: string
      dosExecutable?: string
      dosAutoexec?: string
      dosMountCdrom?: boolean
    },
  ) => {
    await updateLibraryGame(gameHash, {
      ...details,
      descriptionChecked: true,
    })
    await refreshLibrary()
  }

  const updateDosConfig = async (
    gameHash: string,
    patch: {
      dosExecutable?: string
      dosAutoexec?: string
      dosMountCdrom?: boolean
      dosShortcuts?: DosCustomShortcut[]
    },
  ) => {
    const updated = await updateLibraryGame(gameHash, patch)
    await refreshLibrary()
    return updated
  }

  const touchLastPlayed = async (gameHash: string, addSeconds = 0) => {
    const current = games.value.find((game) => game.gameHash === gameHash)
    await updateLibraryGame(gameHash, {
      lastPlayedAt: new Date().toISOString(),
      playTimeSeconds: (current?.playTimeSeconds ?? 0) + Math.max(0, Math.round(addSeconds)),
    })
    await refreshLibrary()
  }

  const removeGame = async (gameHash: string, alsoDeleteLocalSaves = false) => {
    await deleteLibraryGame(gameHash, alsoDeleteLocalSaves)
    await refreshLibrary()
  }

  return {
    games,
    isLoading,
    isImporting,
    storageInfo,
    refreshLibrary,
    importFiles,
    toggleFavorite,
    renameGame,
    updateGameDetails,
    updateDosConfig,
    touchLastPlayed,
    removeGame,
  }
}
