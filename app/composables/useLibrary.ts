import { detectSystemFromFileName } from '~/data/systems'
import type {
  CloudLibraryEntry,
  CloudLinkSuggestion,
  DosCustomShortcut,
  DosCyclesPreset,
  DosMouseMode,
  GameCatalogEntry,
  GameMetadataCandidate,
  LibraryGame,
  StorageUsageEstimate,
  SystemId,
} from '~/types/emulator'
import { packageCueBundleAsZip, parseCueReferencedFiles } from '~/utils/dos-zip'
import {
  findExactCloudAliasMatch,
  findSuggestedCloudMatches,
  resolveSaveKey,
} from '~/utils/game-identity'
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
  linkSuggestions: CloudLinkSuggestion[]
}

export interface RelinkCloudGameResult {
  game: LibraryGame
  exactHashMatch: boolean
  linkedToCloudSaveKey: boolean
}

interface GameInfoApiResponse {
  found: boolean
  description: string
  coverUrl?: string
  thumbnailUrl?: string
  releaseYear?: number
  genres?: string[]
  source?: 'igdb' | 'wikipedia-fr' | 'wikipedia-en'
  matchedTitle?: string
  candidates?: GameMetadataCandidate[]
}

export interface GameSearchApiResponse {
  found: boolean
  provider: 'igdb' | 'wikipedia'
  candidates: GameMetadataCandidate[]
}

const MAX_SYNC_COVER_LENGTH = 720_000

const isLocalServerCoverUrl = (url?: string): boolean => Boolean(url?.startsWith('/api/covers/'))

const isMetadataConsideredValidated = (
  game: Pick<
    LibraryGame,
    'metadataValidated' | 'coverUrl' | 'description' | 'releaseYear' | 'genres'
  >,
): boolean =>
  Boolean(
    game.metadataValidated ||
      game.coverUrl ||
      (game.description?.trim() && !isLegacySystemBlurb(game.description)) ||
      game.releaseYear !== undefined ||
      (game.genres && game.genres.length > 0),
  )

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

export const searchGameInfoFromApi = async (
  title: string,
  systemId: SystemId,
  limit = 5,
): Promise<GameSearchApiResponse> => {
  const params = new URLSearchParams({
    title,
    system: systemId,
    mode: 'search',
    limit: String(limit),
  })
  const response = await fetch(`/api/game-info?${params.toString()}`)
  if (!response.ok) {
    return { found: false, provider: 'wikipedia', candidates: [] }
  }
  return (await response.json()) as GameSearchApiResponse
}

export const fetchCatalogEntryFromApi = async (
  gameHash: string,
): Promise<GameCatalogEntry | null> => {
  try {
    const response = await fetch(`/api/catalog/${encodeURIComponent(gameHash)}`, {
      cache: 'no-store',
    })
    if (!response.ok) return null
    const data = (await response.json()) as { found?: boolean; entry?: GameCatalogEntry | null }
    return data.found && data.entry ? data.entry : null
  } catch {
    return null
  }
}

const toCloudPayload = (
  game: LibraryGame,
  existingCloudByKey?: Map<string, CloudLibraryEntry>,
): CloudLibraryEntry => {
  const canonicalKey = resolveSaveKey(game)
  const existingCloud = existingCloudByKey?.get(canonicalKey)
  const linkedSet = new Set<string>(existingCloud?.linkedHashes ?? [])
  if (game.gameHash !== canonicalKey) {
    linkedSet.add(game.gameHash)
  }
  linkedSet.delete(canonicalKey)

  return {
    gameHash: canonicalKey,
    linkedHashes: linkedSet.size > 0 ? Array.from(linkedSet) : undefined,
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
    releaseYear: game.releaseYear,
    genres: game.genres,
    metadataValidated: isMetadataConsideredValidated(game),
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
  }
}

const mergeLocalAndCloudGames = (
  localItems: LibraryGame[],
  cloudItems: CloudLibraryEntry[],
): LibraryGame[] => {
  const cloudByAnyHash = new Map<string, CloudLibraryEntry>()
  for (const entry of cloudItems) {
    cloudByAnyHash.set(entry.gameHash, entry)
    for (const alias of entry.linkedHashes ?? []) {
      cloudByAnyHash.set(alias, entry)
    }
  }

  const merged: LibraryGame[] = []
  const seenCloudPrimaryHashes = new Set<string>()

  for (const local of localItems) {
    const cloud = cloudByAnyHash.get(resolveSaveKey(local)) ?? cloudByAnyHash.get(local.gameHash)
    if (cloud) {
      seenCloudPrimaryHashes.add(cloud.gameHash)
    }
    const resolvedKey = cloud && cloud.gameHash !== local.gameHash ? cloud.gameHash : local.saveKey

    merged.push({
      ...local,
      saveKey: resolvedKey,
      romAvailable: true,
      cloudSaveSlots: cloud?.cloudSaveSlots,
      cloudSaveUpdatedAt: cloud?.cloudSaveUpdatedAt,
    })
  }

  for (const cloud of cloudItems) {
    if (seenCloudPrimaryHashes.has(cloud.gameHash)) continue
    merged.push({
      id: cloud.gameHash,
      gameHash: cloud.gameHash,
      title: cloud.title,
      description: cloud.description ?? '',
      descriptionChecked: Boolean(cloud.description || cloud.metadataValidated),
      metadataValidated: cloud.metadataValidated,
      coverUrl: cloud.coverUrl,
      fallbackCoverUrl: cloud.fallbackCoverUrl,
      releaseYear: cloud.releaseYear,
      genres: cloud.genres,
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

  const adoptLocalizedServerCovers = async (
    remoteEntries: readonly CloudLibraryEntry[],
  ): Promise<boolean> => {
    const remoteByAnyHash = new Map<string, CloudLibraryEntry>()
    for (const remote of remoteEntries) {
      remoteByAnyHash.set(remote.gameHash, remote)
      for (const alias of remote.linkedHashes ?? []) {
        remoteByAnyHash.set(alias, remote)
      }
    }

    let localChanged = false
    for (const local of localGames.value) {
      const remote =
        remoteByAnyHash.get(resolveSaveKey(local)) ?? remoteByAnyHash.get(local.gameHash)
      if (!remote) continue

      const upgradeCover =
        isLocalServerCoverUrl(remote.coverUrl) && local.coverUrl !== remote.coverUrl
      const upgradeFallback =
        isLocalServerCoverUrl(remote.fallbackCoverUrl) &&
        local.fallbackCoverUrl !== remote.fallbackCoverUrl

      if (upgradeCover || upgradeFallback) {
        await updateLibraryGame(
          local.gameHash,
          {
            ...(upgradeCover ? { coverUrl: remote.coverUrl } : {}),
            ...(upgradeFallback ? { fallbackCoverUrl: remote.fallbackCoverUrl } : {}),
          },
          { preserveUpdatedAt: true },
        )
        localChanged = true
      }
    }

    if (localChanged) {
      localGames.value = await listLibraryGames()
    }
    return localChanged
  }

  const pushMetadataToCloud = async (items: LibraryGame[]): Promise<void> => {
    if (import.meta.server || !cloudAuthenticated.value || items.length === 0) return
    try {
      const cloudMap = new Map(cloudHistory.value.map((e) => [e.gameHash, e]))
      const response = await fetch('/api/library', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ games: items.map((item) => toCloudPayload(item, cloudMap)) }),
      })
      if (response.ok) {
        const data = (await response.json()) as { games?: CloudLibraryEntry[] }
        if (Array.isArray(data.games)) {
          cloudHistory.value = data.games
          await adoptLocalizedServerCovers(data.games)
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

      const resolvedCover = info.coverUrl ?? info.thumbnailUrl
      const nextCoverUrl =
        !latest.coverUrl && info.source === 'igdb' && resolvedCover
          ? resolvedCover
          : latest.coverUrl

      const updated = await updateLibraryGame(game.gameHash, {
        description: nextDescription,
        descriptionChecked: true,
        metadataValidated: info.found ? true : latest.metadataValidated,
        coverUrl: nextCoverUrl,
        fallbackCoverUrl: resolvedCover ?? latest.fallbackCoverUrl,
        releaseYear: latest.releaseYear ?? info.releaseYear,
        genres: latest.genres ?? info.genres,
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

      // Apply newer cloud metadata (and discovered linkedHashes) to locally cached games
      const remoteByAnyHash = new Map<string, CloudLibraryEntry>()
      for (const remote of remoteEntries) {
        remoteByAnyHash.set(remote.gameHash, remote)
        for (const alias of remote.linkedHashes ?? []) {
          remoteByAnyHash.set(alias, remote)
        }
      }

      let localUpdated = false
      for (const local of localGames.value) {
        const remote =
          remoteByAnyHash.get(resolveSaveKey(local)) ?? remoteByAnyHash.get(local.gameHash)
        if (!remote) continue

        const needsSaveKeyLink =
          remote.gameHash !== local.gameHash && local.saveKey !== remote.gameHash
        const remoteUpdated = Date.parse(remote.updatedAt) || 0
        const localUpdatedMs =
          Date.parse(local.updatedAt ?? local.lastPlayedAt ?? local.addedAt) || 0
        const remoteHasValidatedMetadata = Boolean(
          remote.metadataValidated || remote.coverUrl || remote.description,
        )
        const localIsUnvalidated = !isMetadataConsideredValidated(local)
        const shouldAdoptRemoteMetadata =
          remoteUpdated > localUpdatedMs || (remoteHasValidatedMetadata && localIsUnvalidated)
        const shouldUpgradeLocalCover =
          isLocalServerCoverUrl(remote.coverUrl) && local.coverUrl !== remote.coverUrl

        if (needsSaveKeyLink || shouldAdoptRemoteMetadata || shouldUpgradeLocalCover) {
          await updateLibraryGame(
            local.gameHash,
            {
              ...(needsSaveKeyLink ? { saveKey: remote.gameHash } : {}),
              ...(shouldUpgradeLocalCover ? { coverUrl: remote.coverUrl } : {}),
              ...(shouldAdoptRemoteMetadata
                ? {
                    title: remote.title,
                    description: remote.description ?? local.description,
                    descriptionChecked:
                      Boolean(remote.description || remote.metadataValidated) ||
                      local.descriptionChecked,
                    metadataValidated: remoteHasValidatedMetadata || local.metadataValidated,
                    coverUrl: remote.coverUrl ?? local.coverUrl,
                    fallbackCoverUrl: remote.fallbackCoverUrl ?? local.fallbackCoverUrl,
                    releaseYear: remote.releaseYear ?? local.releaseYear,
                    genres: remote.genres ?? local.genres,
                    favorite: remote.favorite,
                    lastPlayedAt: remote.lastPlayedAt ?? local.lastPlayedAt,
                    playTimeSeconds: Math.max(local.playTimeSeconds, remote.playTimeSeconds),
                    dosExecutable: remote.dosExecutable ?? local.dosExecutable,
                    dosAutoexec: remote.dosAutoexec ?? local.dosAutoexec,
                    dosMountCdrom: remote.dosMountCdrom ?? local.dosMountCdrom,
                    dosCycles: remote.dosCycles ?? local.dosCycles,
                    dosMouseMode: remote.dosMouseMode ?? local.dosMouseMode,
                    dosShortcuts: remote.dosShortcuts ?? local.dosShortcuts,
                  }
                : {}),
            },
            { preserveUpdatedAt: !shouldAdoptRemoteMetadata },
          )
          localUpdated = true
        }
      }

      if (localUpdated) {
        localGames.value = await listLibraryGames()
      }

      cloudHistory.value = remoteEntries
      rebuildMergedGames()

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

  const applyCloudLinkToLocalGame = async (
    localGame: LibraryGame,
    targetEntry: CloudLibraryEntry,
    exactHashMatch = false,
  ): Promise<LibraryGame> => {
    const targetSaveKey = targetEntry.gameHash
    const targetHasMetadata = Boolean(
      targetEntry.metadataValidated ||
        targetEntry.coverUrl ||
        targetEntry.description ||
        targetEntry.releaseYear !== undefined ||
        (targetEntry.genres && targetEntry.genres.length > 0),
    )
    const merged = await updateLibraryGame(localGame.gameHash, {
      saveKey: localGame.gameHash === targetSaveKey ? '' : targetSaveKey,
      title: targetEntry.title || localGame.title,
      description: targetEntry.description ?? localGame.description ?? '',
      descriptionChecked: targetHasMetadata || localGame.descriptionChecked,
      metadataValidated: targetHasMetadata || localGame.metadataValidated,
      coverUrl: targetEntry.coverUrl ?? localGame.coverUrl ?? '',
      fallbackCoverUrl: targetEntry.fallbackCoverUrl ?? localGame.fallbackCoverUrl ?? '',
      releaseYear: targetEntry.releaseYear ?? localGame.releaseYear,
      genres: targetEntry.genres ?? localGame.genres,
      favorite: targetEntry.favorite || localGame.favorite,
      lastPlayedAt: targetEntry.lastPlayedAt ?? localGame.lastPlayedAt,
      playTimeSeconds: Math.max(localGame.playTimeSeconds, targetEntry.playTimeSeconds),
      // Keep newly detected executable when linking a different DOS zip revision
      dosExecutable: exactHashMatch
        ? (targetEntry.dosExecutable ?? localGame.dosExecutable)
        : (localGame.dosExecutable ?? targetEntry.dosExecutable),
      dosAutoexec: exactHashMatch
        ? (targetEntry.dosAutoexec ?? localGame.dosAutoexec)
        : localGame.dosAutoexec,
      dosMountCdrom: exactHashMatch
        ? (targetEntry.dosMountCdrom ?? localGame.dosMountCdrom)
        : localGame.dosMountCdrom,
      dosCycles: targetEntry.dosCycles ?? localGame.dosCycles,
      dosMouseMode: targetEntry.dosMouseMode ?? localGame.dosMouseMode,
      dosShortcuts: targetEntry.dosShortcuts ?? localGame.dosShortcuts,
    })

    return merged ?? localGame
  }

  const applyCatalogEntryToLocalGame = async (
    localGame: LibraryGame,
    catalogEntry: GameCatalogEntry,
  ): Promise<LibraryGame> => {
    const exactHashMatch = catalogEntry.gameHash === localGame.gameHash
    const merged = await updateLibraryGame(localGame.gameHash, {
      saveKey: exactHashMatch ? '' : catalogEntry.gameHash,
      title: catalogEntry.title || localGame.title,
      description: catalogEntry.description ?? localGame.description ?? '',
      descriptionChecked: true,
      metadataValidated: true,
      coverUrl: catalogEntry.coverUrl ?? localGame.coverUrl ?? '',
      fallbackCoverUrl: catalogEntry.fallbackCoverUrl ?? localGame.fallbackCoverUrl ?? '',
      releaseYear: catalogEntry.releaseYear ?? localGame.releaseYear,
      genres: catalogEntry.genres ?? localGame.genres,
      dosExecutable: exactHashMatch
        ? (catalogEntry.dosExecutable ?? localGame.dosExecutable)
        : (localGame.dosExecutable ?? catalogEntry.dosExecutable),
      dosAutoexec: exactHashMatch
        ? (catalogEntry.dosAutoexec ?? localGame.dosAutoexec)
        : localGame.dosAutoexec,
      dosMountCdrom: exactHashMatch
        ? (catalogEntry.dosMountCdrom ?? localGame.dosMountCdrom)
        : localGame.dosMountCdrom,
      dosCycles: catalogEntry.dosCycles ?? localGame.dosCycles,
      dosMouseMode: catalogEntry.dosMouseMode ?? localGame.dosMouseMode,
      dosShortcuts: catalogEntry.dosShortcuts ?? localGame.dosShortcuts,
    })

    return merged ?? localGame
  }

  const importFiles = async (
    files: FileList | File[],
    forcedSystemId?: SystemId,
  ): Promise<ImportBatchResult> => {
    isImporting.value = true
    const imported: LibraryGame[] = []
    const errors: Array<{ fileName: string; message: string }> = []
    const linkSuggestions: CloudLinkSuggestion[] = []
    const readyToPush: LibraryGame[] = []

    try {
      const preparedFiles = await prepareBatchFiles(Array.from(files))
      for (const file of preparedFiles) {
        try {
          let game = await importRomFile(file, forcedSystemId)
          if (cloudAuthenticated.value) {
            const aliasMatch =
              cloudHistory.value.length > 0
                ? findExactCloudAliasMatch(game.gameHash, cloudHistory.value)
                : null
            if (aliasMatch) {
              const exactHashMatch = aliasMatch.gameHash === game.gameHash
              game = await applyCloudLinkToLocalGame(game, aliasMatch, exactHashMatch)
              readyToPush.push(game)
            } else {
              const catalogMatch = await fetchCatalogEntryFromApi(game.gameHash)
              if (catalogMatch) {
                game = await applyCatalogEntryToLocalGame(game, catalogMatch)
                readyToPush.push(game)
              } else {
                const suggestions =
                  cloudHistory.value.length > 0
                    ? findSuggestedCloudMatches(game, cloudHistory.value, 1)
                    : []
                const topCandidate = suggestions[0]
                if (topCandidate) {
                  linkSuggestions.push({ localGame: game, candidate: topCandidate })
                } else {
                  readyToPush.push(game)
                }
              }
            }
          } else {
            readyToPush.push(game)
          }
          imported.push(game)
        } catch (error) {
          errors.push({
            fileName: file.name,
            message: error instanceof Error ? error.message : 'Erreur lors de import.',
          })
        }
      }
      await refreshLibrary()
      if (readyToPush.length > 0 && cloudAuthenticated.value) {
        void pushMetadataToCloud(readyToPush)
      }
      return { imported, errors, linkSuggestions }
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
      const targetSaveKey = resolveSaveKey(targetGame)
      const exactHashMatch = imported.gameHash === targetSaveKey

      const targetCloudEntry: CloudLibraryEntry = cloudHistory.value.find(
        (entry) => entry.gameHash === targetSaveKey,
      ) ?? {
        gameHash: targetSaveKey,
        title: targetGame.title,
        systemId: targetGame.systemId,
        fileName: targetGame.fileName,
        sizeBytes: targetGame.sizeBytes,
        description: targetGame.description,
        coverUrl: targetGame.coverUrl,
        fallbackCoverUrl: targetGame.fallbackCoverUrl,
        releaseYear: targetGame.releaseYear,
        genres: targetGame.genres,
        favorite: targetGame.favorite,
        addedAt: targetGame.addedAt,
        lastPlayedAt: targetGame.lastPlayedAt,
        playTimeSeconds: targetGame.playTimeSeconds,
        updatedAt: targetGame.updatedAt ?? new Date().toISOString(),
        dosExecutable: targetGame.dosExecutable,
        dosAutoexec: targetGame.dosAutoexec,
        dosMountCdrom: targetGame.dosMountCdrom,
        dosCycles: targetGame.dosCycles,
        dosMouseMode: targetGame.dosMouseMode,
        dosShortcuts: targetGame.dosShortcuts,
      }

      imported = await applyCloudLinkToLocalGame(imported, targetCloudEntry, exactHashMatch)

      await refreshLibrary()
      if (cloudAuthenticated.value) {
        await pushMetadataToCloud([imported])
      }
      return {
        game: imported,
        exactHashMatch,
        linkedToCloudSaveKey: !exactHashMatch,
      }
    } finally {
      isImporting.value = false
    }
  }

  const linkGameToCloudEntry = async (
    localGameHash: string,
    targetSaveKey: string,
  ): Promise<LibraryGame | null> => {
    const local = await getLibraryGame(localGameHash)
    if (!local) return null

    const targetEntry = cloudHistory.value.find((e) => e.gameHash === targetSaveKey)
    const updated = targetEntry
      ? await applyCloudLinkToLocalGame(local, targetEntry, false)
      : await updateLibraryGame(localGameHash, { saveKey: targetSaveKey })

    if (!updated) return null

    // Clean up any duplicate standalone cloud entry previously created for localGameHash
    if (
      cloudAuthenticated.value &&
      localGameHash !== targetSaveKey &&
      cloudHistory.value.some((e) => e.gameHash === localGameHash)
    ) {
      await fetch(`/api/library/${encodeURIComponent(localGameHash)}`, {
        method: 'DELETE',
      }).catch(() => undefined)
      cloudHistory.value = cloudHistory.value.filter((e) => e.gameHash !== localGameHash)
    }

    await refreshLibrary()
    if (cloudAuthenticated.value) {
      await pushMetadataToCloud([updated])
    }
    return updated
  }

  const unlinkGameFromCloudEntry = async (localGameHash: string): Promise<LibraryGame | null> => {
    const updated = await updateLibraryGame(localGameHash, { saveKey: '' })
    await refreshLibrary()
    if (updated && cloudAuthenticated.value) {
      await pushMetadataToCloud([updated])
    }
    return updated
  }

  const confirmKeepSeparate = async (localGameHash: string): Promise<void> => {
    const local = await getLibraryGame(localGameHash)
    if (local && cloudAuthenticated.value) {
      await pushMetadataToCloud([local])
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
      releaseYear?: number
      genres?: string[]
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
        metadataValidated: true,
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
      metadataValidated: true,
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
      const targetCloudKey = current ? resolveSaveKey(current) : gameHash
      await fetch(`/api/library/${encodeURIComponent(targetCloudKey)}`, {
        method: 'DELETE',
      }).catch(() => undefined)
      cloudHistory.value = cloudHistory.value.filter((entry) => entry.gameHash !== targetCloudKey)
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
    linkGameToCloudEntry,
    unlinkGameFromCloudEntry,
    confirmKeepSeparate,
    toggleFavorite,
    renameGame,
    updateGameDetails,
    updateDosConfig,
    touchLastPlayed,
    removeGame,
  }
}
