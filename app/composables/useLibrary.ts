import type { LibraryGame, StorageUsageEstimate, SystemId } from '~/types/emulator'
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

  const refreshLibrary = async () => {
    if (import.meta.server) return
    isLoading.value = true
    try {
      const [items, estimate] = await Promise.all([listLibraryGames(), getStorageUsageEstimate()])
      games.value = items
      storageInfo.value = estimate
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
    details: { title: string; description: string; coverUrl: string },
  ) => {
    await updateLibraryGame(gameHash, details)
    await refreshLibrary()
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
    touchLastPlayed,
    removeGame,
  }
}
