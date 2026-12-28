import { detectSystemFromFileName } from '~/data/systems'
import type {
  CloudLibraryEntry,
  DosCustomShortcut,
  DosCyclesPreset,
  DosMouseMode,
  LibraryGame,
  StorageUsageEstimate,
  SystemId,
} from '~/types/emulator'
import { packageCueBundleAsZip, parseCueReferencedFiles } from '~/utils/dos-zip'
import {
  deleteLibraryGame,
  getLibraryGame,
  getStorageUsageEstimate,
  importRomFile,
  listLibraryGames,
  updateLibraryGame,
} from '~/utils/rom-storage'

export interface ImportBatchResult {
  imported: LibraryGame[]
  errors: Array<{ fileName: string; message: string }>
}

export interface RelinkCloudGameResult {
  game: LibraryGame
  exactHashMatch: boolean
}

interface GameInfoApiResponse {
  found: boolean
  description: string
  thumbnailUrl?: string
}

const MAX_SYNC_COVER_LENGTH = 60_000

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

const toCloudPayload = (game: LibraryGame): CloudLibraryEntry => ({
  gameHash: game.gameHash,
  title: game.title,
  systemId: game.systemId,
  fileName: game.fileName,
  sizeBytes: game.sizeBytes,
  description: game.description,
  coverUrl:
    game.coverUrl && game.coverUrl.length <= MAX_SYNC_COVER_LENGTH ? game.coverUrl : undefined,
  fallbackCoverUrl:
    game.fallbackCoverUrl && game.fallbackCoverUrl.length <= MAX_SYNC_COVER_LENGTH
      ? game.fallbackCoverUrl
      : undefined,
  favorite: game.favorite,
  addedAt: game.addedAt,
  lastPlayedAt: game.lastPlayedAt,
  playTimeSeconds: game.playTimeSeconds,
  updatedAt: game.updatedAt ?? game.lastPlayedAt ?? game.addedAt,
  dosExecutable: game.dosExecutable,
  dosExecutables: game.dosExecutables,
  dosAutoexec: game.dosAutoexec,
  dosMountCdrom: game.dosMountCdrom,
  dosCycles: game.dosCycles,
  dosMouseMode: game.dosMouseMode,
  dosShortcuts: game.dosShortcuts,
})

const mergeLocalAndCloudGames = (
  localItems: LibraryGame[],
  cloudItems: CloudLibraryEntry[],
): LibraryGame[] => {
  const cloudByHash = new Map<string, CloudLibraryEntry>()
  for (const entry of cloudItems) {
    cloudByHash.set(entry.gameHash, entry)
  }

  const merged: LibraryGame[] = []
  const seenHashes = new Set<string>()

  for (const local of localItems) {
    seenHashes.add(local.gameHash)
    const cloud = cloudByHash.get(local.gameHash)
    merged.push({
      ...local,
      romAvailable: true,
      cloudSaveSlots: cloud?.cloudSaveSlots,
      cloudSaveUpdatedAt: cloud?.cloudSaveUpdatedAt,
    })
  }

  for (const cloud of cloudItems) {
    if (seenHashes.has(cloud.gameHash)) continue
    merged.push({
      id: cloud.gameHash,
      gameHash: cloud.gameHash,
      title: cloud.title,
      description: cloud.description ?? '',
      descriptionChecked: Boolean(cloud.description),
      coverUrl: cloud.coverUrl,
      fallbackCoverUrl: cloud.fallbackCoverUrl,
      fileName: cloud.fileName,
      systemId: cloud.systemId,
      sizeBytes: cloud.sizeBytes,
      addedAt: cloud.addedAt,
      lastPlayedAt: cloud.lastPlayedAt,
      updatedAt: cloud.updatedAt,
      favorite: cloud.favorite,
      storageBackend: 'cloud',
      romAvailable: false,
      cloudSaveSlots: cloud.cloudSaveSlots,
      cloudSaveUpdatedAt: cloud.cloudSaveUpdatedAt,
      playTimeSeconds: cloud.playTimeSeconds,
      dosExecutable: cloud.dosExecutable,
      dosExecutables: cloud.dosExecutables,
      dosAutoexec: cloud.dosAutoexec,
      dosMountCdrom: cloud.dosMountCdrom,
      dosCycles: cloud.dosCycles,
      dosMouseMode: cloud.dosMouseMode,
      dosShortcuts: cloud.dosShortcuts,
    })
  }

  return merged.sort((a, b) => {
    const aTime = a.lastPlayedAt ?? a.cloudSaveUpdatedAt ?? a.addedAt
    const bTime = b.lastPlayedAt ?? b.cloudSaveUpdatedAt ?? b.addedAt
    return bTime.localeCompare(aTime)
  })
}

export const useLibrary = () => {
  const games = useState<LibraryGame[]>('library-games', () => [])
  const localGames = useState<LibraryGame[]>('library-local-games', () => [])
  const cloudHistory = useState<CloudLibraryEntry[]>('library-cloud-history', () => [])
  const isLoading = useState<boolean>('library-loading', () => false)
  const isImporting = useState<boolean>('library-importing', () => false)
  const isSyncingHistory = useState<boolean>('library-syncing-history', () => false)
  const storageInfo = useState<StorageUsageEstimate>('library-storage', () => ({
    usageBytes: 0,
    quotaBytes: 0,
    libraryBytes: 0,
    persisted: false,
  }))

  const cloudAuthenticated = useState<boolean>('cloud-auth-authenticated', () => false)

  const rebuildMergedGames = () => {
    games.value = mergeLocalAndCloudGames(localGames.value, cloudHistory.value)
  }

  const pushMetadataToCloud = async (items: LibraryGame[]): Promise<void> => {
    if (import.meta.server || !cloudAuthenticated.value || items.length === 0) return
    try {
      const response = await fetch('/api/library', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ games: items.map(toCloudPayload) }),
      })
      if (response.ok) {
        const data = (await response.json()) as { games?: CloudLibraryEntry[] }
        if (Array.isArray(data.games)) {
          cloudHistory.value = data.games
          rebuildMergedGames()
        }
      }
    } catch {
      // Non-blocking background sync
    }
  }

  const enrichSingleGame = async (game: LibraryGame): Promise<void> => {
    try {
      const info = await fetchGameInfoFromApi(game.title, game.systemId)
      const latest = await getLibraryGame(game.gameHash)
      if (!latest || (latest.descriptionChecked && !isLegacySystemBlurb(latest.description))) {
        return
      }
      const nextDescription = info.found
        ? info.description
        : isLegacySystemBlurb(latest.description)
          ? ''
          : (latest.description ?? '')

      const updated = await updateLibraryGame(game.gameHash, {
        description: nextDescription,
        descriptionChecked: true,
        fallbackCoverUrl: info.thumbnailUrl ?? latest.fallbackCoverUrl,
      })
      if (updated && cloudAuthenticated.value) {
        void pushMetadataToCloud([updated])
      }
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
      localGames.value = items
      storageInfo.value = estimate
      rebuildMergedGames()

      // Clean legacy emulator blurbs and lazily enrich missing real game descriptions
      const needsEnrichment = items.filter(
        (game) =>
          isLegacySystemBlurb(game.description) ||
          (!game.description?.trim() && !game.descriptionChecked),
      )

      if (needsEnrichment.length > 0) {
        void Promise.all(needsEnrichment.map((game) => enrichSingleGame(game))).then(async () => {
          localGames.value = await listLibraryGames()
          rebuildMergedGames()
        })
      }
    } finally {
      isLoading.value = false
    }
  }

  const syncCloudLibrary = async () => {
    if (import.meta.server || !cloudAuthenticated.value) {
      cloudHistory.value = []
      rebuildMergedGames()
      return
    }

    isSyncingHistory.value = true
    try {
      const response = await fetch('/api/library', { cache: 'no-store' })
      if (!response.ok) {
        if (response.status === 401 || response.status === 503) {
          cloudHistory.value = []
          rebuildMergedGames()
        }
        return
      }

      const data = (await response.json()) as { games?: CloudLibraryEntry[] }
      const remoteEntries = Array.isArray(data.games) ? data.games : []

      // Apply newer cloud metadata to locally cached games without touching ROM binaries
      const localMap = new Map(localGames.value.map((g) => [g.gameHash, g]))
      let localUpdated = false
      for (const remote of remoteEntries) {
        const local = localMap.get(remote.gameHash)
        if (!local) continue
        const remoteUpdated = Date.parse(remote.updatedAt) || 0
        const localUpdatedMs =
          Date.parse(local.updatedAt ?? local.lastPlayedAt ?? local.addedAt) || 0
        if (remoteUpdated > localUpdatedMs) {
          await updateLibraryGame(local.gameHash, {
            title: remote.title,
            description: remote.description ?? local.description,
            coverUrl: remote.coverUrl ?? local.coverUrl,
            fallbackCoverUrl: remote.fallbackCoverUrl ?? local.fallbackCoverUrl,
            favorite: remote.favorite,
            lastPlayedAt: remote.lastPlayedAt ?? local.lastPlayedAt,
            playTimeSeconds: Math.max(local.playTimeSeconds, remote.playTimeSeconds),
            dosExecutable: remote.dosExecutable ?? local.dosExecutable,
            dosAutoexec: remote.dosAutoexec ?? local.dosAutoexec,
            dosMountCdrom: remote.dosMountCdrom ?? local.dosMountCdrom,
            dosCycles: remote.dosCycles ?? local.dosCycles,
            dosMouseMode: remote.dosMouseMode ?? local.dosMouseMode,
            dosShortcuts: remote.dosShortcuts ?? local.dosShortcuts,
          })
          localUpdated = true
        }
      }

      if (localUpdated) {
        localGames.value = await listLibraryGames()
      }

      cloudHistory.value = remoteEntries
      rebuildMergedGames()

      // Push any local metadata entries back up so all devices see them
      if (localGames.value.length > 0) {
        await pushMetadataToCloud(localGames.value)
      }
    } catch {
      // Keep local library intact when offline
    } finally {
      isSyncingHistory.value = false
    }
  }

  const clearCloudHistory = () => {
    cloudHistory.value = []
    rebuildMergedGames()
  }

  const prepareBatchFiles = async (rawFiles: File[]): Promise<File[]> => {
    const cueFiles = rawFiles.filter((f) => f.name.trim().toLowerCase().endsWith('.cue'))
    if (cueFiles.length === 0) return rawFiles

    const trackCandidates = rawFiles.filter((f) => /\.(bin|img|iso|wav|ogg)$/i.test(f.name.trim()))
    if (trackCandidates.length === 0) return rawFiles

    const consumed = new Set<File>()
    const output: File[] = []

    for (const cueFile of cueFiles) {
      const cueText = await cueFile.text()
      const referenced = new Set(parseCueReferencedFiles(cueText))

      let matchedTracks = trackCandidates.filter(
        (track) => !consumed.has(track) && referenced.has(track.name.trim().toLowerCase()),
      )
      if (matchedTracks.length === 0 && cueFiles.length === 1) {
        matchedTracks = trackCandidates.filter((track) => !consumed.has(track))
      }

      if (matchedTracks.length > 0) {
        consumed.add(cueFile)
        const entries: Array<{ fileName: string; data: Uint8Array }> = [
          { fileName: cueFile.name, data: new Uint8Array(await cueFile.arrayBuffer()) },
        ]
        for (const track of matchedTracks) {
          consumed.add(track)
          entries.push({
            fileName: track.name,
            data: new Uint8Array(await track.arrayBuffer()),
          })
        }
        const zipped = packageCueBundleAsZip(entries)
        const zipCopy = new Uint8Array(zipped.byteLength)
        zipCopy.set(zipped)
        const zipName = `${cueFile.name.replace(/\.cue$/i, '')}.zip`
        output.push(new File([zipCopy], zipName, { type: 'application/zip' }))
      }
    }

    for (const file of rawFiles) {
      if (!consumed.has(file)) {
        output.push(file)
      }
    }
    return output
  }

  const importFiles = async (
    files: FileList | File[],
    forcedSystemId?: SystemId,
  ): Promise<ImportBatchResult> => {
    isImporting.value = true
    const imported: LibraryGame[] = []
    const errors: Array<{ fileName: string; message: string }> = []

    try {
      const preparedFiles = await prepareBatchFiles(Array.from(files))
      for (const file of preparedFiles) {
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
      if (imported.length > 0 && cloudAuthenticated.value) {
        void pushMetadataToCloud(imported)
      }
      return { imported, errors }
    } finally {
      isImporting.value = false
    }
  }

  const relinkCloudGame = async (
    targetGame: LibraryGame,
    file: File,
  ): Promise<RelinkCloudGameResult> => {
    isImporting.value = true
    try {
      const lower = file.name.trim().toLowerCase()
      const forcedSystemId: SystemId | undefined =
        targetGame.systemId === 'dos' ||
        targetGame.systemId === 'arcade' ||
        targetGame.systemId === 'amiga'
          ? targetGame.systemId
          : detectSystemFromFileName(file.name) || lower.endsWith('.zip')
            ? undefined
            : targetGame.systemId

      let imported = await importRomFile(file, forcedSystemId)
      const exactHashMatch = imported.gameHash === targetGame.gameHash

      if (exactHashMatch) {
        const merged = await updateLibraryGame(imported.gameHash, {
          title: targetGame.title,
          description: targetGame.description ?? '',
          descriptionChecked: Boolean(targetGame.description),
          coverUrl: targetGame.coverUrl ?? '',
          fallbackCoverUrl: targetGame.fallbackCoverUrl ?? '',
          favorite: targetGame.favorite,
          lastPlayedAt: targetGame.lastPlayedAt,
          playTimeSeconds: Math.max(imported.playTimeSeconds, targetGame.playTimeSeconds),
          dosExecutable: targetGame.dosExecutable ?? imported.dosExecutable,
          dosAutoexec: targetGame.dosAutoexec ?? imported.dosAutoexec,
          dosMountCdrom: targetGame.dosMountCdrom ?? imported.dosMountCdrom,
          dosCycles: targetGame.dosCycles ?? imported.dosCycles,
          dosMouseMode: targetGame.dosMouseMode ?? imported.dosMouseMode,
          dosShortcuts: targetGame.dosShortcuts ?? imported.dosShortcuts,
        })
        if (merged) {
          imported = merged
        }
      }

      await refreshLibrary()
      if (cloudAuthenticated.value) {
        void pushMetadataToCloud([imported])
      }
      return { game: imported, exactHashMatch }
    } finally {
      isImporting.value = false
    }
  }

  const toggleFavorite = async (gameHash: string) => {
    const current = games.value.find((game) => game.gameHash === gameHash)
    if (!current) return

    if (current.romAvailable === false) {
      const updatedCloud: LibraryGame = {
        ...current,
        favorite: !current.favorite,
        updatedAt: new Date().toISOString(),
      }
      cloudHistory.value = cloudHistory.value.map((entry) =>
        entry.gameHash === gameHash
          ? {
              ...entry,
              favorite: updatedCloud.favorite,
              updatedAt: updatedCloud.updatedAt ?? entry.updatedAt,
            }
          : entry,
      )
      rebuildMergedGames()
      await pushMetadataToCloud([updatedCloud])
      return
    }

    const updated = await updateLibraryGame(gameHash, { favorite: !current.favorite })
    await refreshLibrary()
    if (updated) {
      void pushMetadataToCloud([updated])
    }
  }

  const renameGame = async (gameHash: string, newTitle: string) => {
    const updated = await updateLibraryGame(gameHash, { title: newTitle })
    await refreshLibrary()
    if (updated) {
      void pushMetadataToCloud([updated])
    }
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
      dosCycles?: DosCyclesPreset
    },
  ) => {
    const current = games.value.find((game) => game.gameHash === gameHash)
    if (current?.romAvailable === false) {
      const now = new Date().toISOString()
      const updatedCloud: LibraryGame = {
        ...current,
        ...details,
        coverUrl: details.coverUrl.trim() || undefined,
        updatedAt: now,
      }
      cloudHistory.value = cloudHistory.value.map((entry) =>
        entry.gameHash === gameHash ? { ...entry, ...toCloudPayload(updatedCloud) } : entry,
      )
      rebuildMergedGames()
      await pushMetadataToCloud([updatedCloud])
      return
    }

    const updated = await updateLibraryGame(gameHash, {
      ...details,
      descriptionChecked: true,
    })
    await refreshLibrary()
    if (updated) {
      void pushMetadataToCloud([updated])
    }
  }

  const updateDosConfig = async (
    gameHash: string,
    patch: {
      dosExecutable?: string
      dosAutoexec?: string
      dosMountCdrom?: boolean
      dosCycles?: DosCyclesPreset
      dosMouseMode?: DosMouseMode
      dosShortcuts?: DosCustomShortcut[]
    },
  ) => {
    const updated = await updateLibraryGame(gameHash, patch)
    await refreshLibrary()
    if (updated) {
      void pushMetadataToCloud([updated])
    }
    return updated
  }

  const touchLastPlayed = async (gameHash: string, addSeconds = 0) => {
    const current = localGames.value.find((game) => game.gameHash === gameHash)
    const updated = await updateLibraryGame(gameHash, {
      lastPlayedAt: new Date().toISOString(),
      playTimeSeconds: (current?.playTimeSeconds ?? 0) + Math.max(0, Math.round(addSeconds)),
    })
    await refreshLibrary()
    if (updated) {
      void pushMetadataToCloud([updated])
    }
  }

  const removeGame = async (
    gameHash: string,
    alsoDeleteLocalSaves = false,
    removeFromCloudHistory = false,
  ) => {
    const current = games.value.find((game) => game.gameHash === gameHash)
    const isCloudOnly = current?.romAvailable === false

    if (!isCloudOnly) {
      await deleteLibraryGame(gameHash, alsoDeleteLocalSaves)
    }

    if ((isCloudOnly || removeFromCloudHistory) && cloudAuthenticated.value) {
      await fetch(`/api/library/${encodeURIComponent(gameHash)}`, {
        method: 'DELETE',
      }).catch(() => undefined)
      cloudHistory.value = cloudHistory.value.filter((entry) => entry.gameHash !== gameHash)
    }

    await refreshLibrary()
  }

  return {
    games,
    localGames,
    cloudHistory,
    isLoading,
    isImporting,
    isSyncingHistory,
    storageInfo,
    refreshLibrary,
    syncCloudLibrary,
    clearCloudHistory,
    importFiles,
    relinkCloudGame,
    toggleFavorite,
    renameGame,
    updateGameDetails,
    updateDosConfig,
    touchLastPlayed,
    removeGame,
  }
}
