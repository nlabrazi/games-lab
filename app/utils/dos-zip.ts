import { strToU8, unzipSync, zipSync } from 'fflate'
import { detectSystemFromFileName } from '~/data/systems'
import type { DosCyclesPreset, SystemId } from '~/types/emulator'
import { computeSha256Hex } from './game-hash'

export const DOS_PROMPT_SENTINEL = '__DOS_PROMPT__'

export const DEFAULT_DOS_CYCLES: DosCyclesPreset = 'auto'

export const DOS_CYCLES_PRESETS: ReadonlyArray<{
  value: DosCyclesPreset
  label: string
}> = [
  { value: 'auto', label: 'Auto (recommandé mobile)' },
  { value: 'fixed 8000', label: 'Lent — 8 000 cycles (386)' },
  { value: 'fixed 15000', label: 'Standard — 15 000 cycles (486 / Lands of Lore)' },
  { value: 'fixed 25000', label: 'Rapide — 25 000 cycles (486 DX / Pentium)' },
  { value: 'max', label: 'Max (PC puissant uniquement)' },
]

const VALID_DOS_CYCLES = new Set<string>(DOS_CYCLES_PRESETS.map((preset) => preset.value))

export const normalizeDosCycles = (value?: string): DosCyclesPreset => {
  const trimmed = value?.trim()
  if (trimmed && VALID_DOS_CYCLES.has(trimmed)) {
    return trimmed as DosCyclesPreset
  }
  return DEFAULT_DOS_CYCLES
}

const DOS_EXECUTABLE_PATTERN = /\.(exe|bat|com)$/i
const CD_IMAGE_PATTERN = /\.(iso|cue)$/i
const CUE_FILE_PATTERN = /\.cue$/i
const CUE_TRACK_PATTERN = /\.(bin|img|iso|wav|ogg)$/i
const AMIGA_FLOPPY_PATTERN = /\.(adf|adz|dms|ipf|fdi)$/i
const AMIGA_WHDLOAD_SLAVE_PATTERN = /\.slave$/i

const UTILITY_EXECUTABLE_HINTS = [
  'setup',
  'install',
  'setsound',
  'sndsetup',
  'sound',
  'config',
  'uninst',
  'dos4gw',
  'dos32a',
  'pmodew',
  'cwsdpmi',
  'readme',
  'help',
  'order',
  'catalog',
  'pkunzip',
  'lha',
  'arj',
  'chk',
  'modem',
  'ipx',
  'sersetup',
  'dm',
]

const LAUNCHER_BAT_HINTS = ['play', 'run', 'start', 'go', 'launch']

export type ZipInspectionResult =
  | {
      kind: 'jsdos-bundle'
      executables: string[]
      suggestedExecutable?: string
      cdImagePath?: string
      looksLikeInstaller: boolean
    }
  | {
      kind: 'dos-zip'
      executables: string[]
      suggestedExecutable: string
      cdImagePath?: string
      looksLikeInstaller: boolean
    }
  | {
      kind: 'console-rom'
      entryPath: string
      entryName: string
      systemId: SystemId
    }
  | {
      kind: 'cue-bundle'
      cueEntryPath: string
      cueFileName: string
      trackCount: number
      systemId: SystemId
    }
  | {
      kind: 'amiga-zip'
      diskCount: number
      hasWhdloadSlave: boolean
    }
  | {
      kind: 'unknown'
    }

export interface DosboxConfOptions {
  executablePath?: string
  customAutoexec?: string
  mountCdrom?: boolean
  cdImagePath?: string
  cycles?: string
}

export interface PrepareDosBundleOptions {
  selectedExecutable?: string
  customAutoexec?: string
  mountCdrom?: boolean
  cycles?: string
}

const isSafeZipEntry = (path: string): boolean => {
  if (!path || path.endsWith('/')) return false
  if (path.startsWith('__MACOSX/') || path.includes('/__MACOSX/')) return false
  if (path.startsWith('/') || path.includes('..') || path.includes('\0')) return false
  return true
}

export const listZipEntries = (zipBytes: Uint8Array): string[] => {
  const entries: string[] = []
  unzipSync(zipBytes, {
    filter(file) {
      if (isSafeZipEntry(file.name)) {
        entries.push(file.name)
      }
      return false
    },
  })
  return entries
}

/**
 * Returns true when a js-dos changes archive contains at least one real file
 * (ignoring empty directory entries such as `LandsOL/` emitted by DOSBox on boot).
 */
export const hasMeaningfulDosSaveChanges = (zipBytes: Uint8Array | null | undefined): boolean => {
  if (!zipBytes || zipBytes.byteLength < 22) return false
  try {
    return listZipEntries(zipBytes).length > 0
  } catch {
    return false
  }
}

/**
 * Computes a deterministic SHA-256 over the sorted file entries and contents
 * inside a js-dos changes ZIP, independent of ZIP header timestamps.
 * Returns null when the archive contains no real files.
 */
export const computeDosSaveContentSignature = async (
  zipBytes: Uint8Array | null | undefined,
): Promise<string | null> => {
  if (!zipBytes || zipBytes.byteLength < 22) return null

  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(zipBytes, {
      filter: (file) => isSafeZipEntry(file.name),
    })
  } catch {
    return null
  }

  const sortedNames = Object.keys(entries).sort()
  if (sortedNames.length === 0) return null

  const parts: Uint8Array[] = []
  let totalLength = 0
  for (const name of sortedNames) {
    const fileData = entries[name]
    if (!fileData) continue
    const header = strToU8(`${name}\0${fileData.byteLength}\0`)
    parts.push(header, fileData)
    totalLength += header.byteLength + fileData.byteLength
  }

  if (totalLength === 0) return null
  const combined = new Uint8Array(totalLength)
  let offset = 0
  for (const part of parts) {
    combined.set(part, offset)
    offset += part.byteLength
  }

  return computeSha256Hex(combined)
}

const normalizeToken = (value: string): string =>
  value
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-z0-9]/g, '')

const scoreDosExecutable = (entryPath: string, archiveFileName: string): number => {
  const parts = entryPath.split('/')
  const fileName = parts[parts.length - 1] ?? entryPath
  const baseLower = fileName.replace(/\.[^.]+$/, '').toLowerCase()
  const extLower = fileName.slice(fileName.lastIndexOf('.')).toLowerCase()
  const archiveNorm = normalizeToken(archiveFileName)
  const exeNorm = normalizeToken(fileName)

  let score = 0

  if (parts.length === 1) score += 20
  else if (parts.length === 2) score += 12
  else score -= (parts.length - 2) * 8

  if (exeNorm && archiveNorm && (archiveNorm.includes(exeNorm) || exeNorm.includes(archiveNorm))) {
    score += 45
  }

  if (extLower === '.bat' && LAUNCHER_BAT_HINTS.includes(baseLower)) {
    score += 30
  } else if (extLower === '.exe') {
    score += 10
  } else if (extLower === '.bat') {
    score += 8
  } else if (extLower === '.com') {
    score += 4
  }

  if (UTILITY_EXECUTABLE_HINTS.some((hint) => baseLower === hint || baseLower.startsWith(hint))) {
    score -= 65
  }

  return score
}

export const rankDosExecutables = (entries: string[], archiveFileName: string): string[] => {
  const executables = entries.filter(
    (path) => !path.startsWith('.jsdos/') && DOS_EXECUTABLE_PATTERN.test(path),
  )
  return executables.sort(
    (a, b) => scoreDosExecutable(b, archiveFileName) - scoreDosExecutable(a, archiveFileName),
  )
}

export const findCommonRootFolder = (entries: string[]): string | null => {
  const nonMeta = entries.filter((entry) => !entry.startsWith('.jsdos/'))
  if (nonMeta.length === 0) return null

  const firstSlash = nonMeta[0]?.indexOf('/') ?? -1
  if (firstSlash <= 0) return null

  const candidatePrefix = nonMeta[0]?.slice(0, firstSlash + 1) ?? ''
  if (!candidatePrefix) return null

  return nonMeta.every((entry) => entry.startsWith(candidatePrefix)) ? candidatePrefix : null
}

const findCdImageEntry = (entries: string[]): string | undefined =>
  entries.find((entry) => !entry.startsWith('.jsdos/') && CD_IMAGE_PATTERN.test(entry))

const isInstallerExecutable = (entryPath: string): boolean => {
  const fileName = entryPath.split('/').pop() ?? entryPath
  const baseLower = fileName.replace(/\.[^.]+$/, '').toLowerCase()
  return baseLower === 'install' || baseLower === 'setup'
}

export const inspectZipArchive = (
  zipBytes: Uint8Array,
  archiveFileName: string,
): ZipInspectionResult => {
  const entries = listZipEntries(zipBytes)
  const hasJsDosConf = entries.some((entry) => entry.toLowerCase() === '.jsdos/dosbox.conf')
  const executables = rankDosExecutables(entries, archiveFileName)
  const cdImagePath = findCdImageEntry(entries)
  const looksLikeInstaller =
    Boolean(cdImagePath) ||
    (executables.length > 0 && executables.every((exe) => isInstallerExecutable(exe)))

  if (hasJsDosConf) {
    return {
      kind: 'jsdos-bundle',
      executables,
      suggestedExecutable: executables[0],
      cdImagePath,
      looksLikeInstaller,
    }
  }

  if (executables.length === 0) {
    const cueEntryPath = entries.find((entry) => CUE_FILE_PATTERN.test(entry))
    const trackEntries = entries.filter((entry) => CUE_TRACK_PATTERN.test(entry))
    if (cueEntryPath && trackEntries.length > 0) {
      return {
        kind: 'cue-bundle',
        cueEntryPath,
        cueFileName: cueEntryPath.split('/').pop() ?? cueEntryPath,
        trackCount: trackEntries.length,
        systemId: 'ps1',
      }
    }

    const amigaDiskCount = entries.filter((entry) => AMIGA_FLOPPY_PATTERN.test(entry)).length
    const hasWhdloadSlave = entries.some((entry) => AMIGA_WHDLOAD_SLAVE_PATTERN.test(entry))
    if (amigaDiskCount >= 2 || hasWhdloadSlave) {
      return {
        kind: 'amiga-zip',
        diskCount: amigaDiskCount,
        hasWhdloadSlave,
      }
    }

    for (const entryPath of entries) {
      const entryName = entryPath.split('/').pop() ?? entryPath
      const detectedSystem = detectSystemFromFileName(entryName)
      if (detectedSystem && detectedSystem !== 'dos') {
        return {
          kind: 'console-rom',
          entryPath,
          entryName,
          systemId: detectedSystem,
        }
      }
    }
    return { kind: 'unknown' }
  }

  const suggested = executables[0] ?? DOS_PROMPT_SENTINEL

  return {
    kind: 'dos-zip',
    executables,
    suggestedExecutable: suggested,
    cdImagePath,
    looksLikeInstaller,
  }
}

export const extractZipEntry = (zipBytes: Uint8Array, entryPath: string): Uint8Array => {
  const unzipped = unzipSync(zipBytes, {
    filter: (file) => file.name === entryPath,
  })
  const data = unzipped[entryPath]
  if (!data) {
    throw new Error(`Fichier « ${entryPath} » introuvable dans l'archive ZIP.`)
  }
  return data
}

export const extractCueBundleEntries = (
  zipBytes: Uint8Array,
): Array<{ fileName: string; data: Uint8Array }> => {
  const unzipped = unzipSync(zipBytes, {
    filter: (file) =>
      isSafeZipEntry(file.name) &&
      (CUE_FILE_PATTERN.test(file.name) || CUE_TRACK_PATTERN.test(file.name)),
  })

  const items: Array<{ fileName: string; data: Uint8Array; isCue: boolean }> = []
  for (const [entryPath, data] of Object.entries(unzipped)) {
    const fileName = entryPath.split('/').pop() ?? entryPath
    items.push({
      fileName,
      data,
      isCue: CUE_FILE_PATTERN.test(fileName),
    })
  }

  // Nostalgist launches rom[0] and writes every entry into content/ — ensure the .cue sheet comes first.
  items.sort((a, b) => Number(b.isCue) - Number(a.isCue) || a.fileName.localeCompare(b.fileName))
  return items.map(({ fileName, data }) => ({ fileName, data }))
}

export const parseCueReferencedFiles = (cueText: string): string[] => {
  const refs: string[] = []
  const pattern = /^\s*FILE\s+(?:"([^"]+)"|(\S+))/gim
  for (const match of cueText.matchAll(pattern)) {
    const raw = (match[1] ?? match[2] ?? '').trim()
    const base = raw.split(/[/\\]/).pop()
    if (base) refs.push(base.toLowerCase())
  }
  return refs
}

export const packageCueBundleAsZip = (
  entries: Array<{ fileName: string; data: Uint8Array }>,
): Uint8Array => {
  const archiveEntries: Record<string, Uint8Array> = {}
  for (const { fileName, data } of entries) {
    const cleanName = fileName.split(/[/\\]/).pop() ?? fileName
    if (cleanName) {
      archiveEntries[cleanName] = data
    }
  }
  return zipSync(archiveEntries, { level: 0 })
}

export const buildDosboxConf = (input: string | DosboxConfOptions): string => {
  const options: DosboxConfOptions = typeof input === 'string' ? { executablePath: input } : input

  const autoexecLines = ['mount c .']

  if (options.cdImagePath) {
    const cleanCd = options.cdImagePath.replace(/\\/g, '/').replace(/^\/+/, '')
    autoexecLines.push(`imgmount d "${cleanCd}" -t iso`)
  } else if (options.mountCdrom) {
    autoexecLines.push('mount d . -t cdrom')
  }

  autoexecLines.push('c:')

  const customLines = (options.customAutoexec ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (customLines.length > 0) {
    autoexecLines.push(...customLines)
  } else if (options.executablePath && options.executablePath !== DOS_PROMPT_SENTINEL) {
    const cleanPath = options.executablePath.replace(/\\/g, '/').replace(/^\/+/, '')
    const segments = cleanPath.split('/').filter(Boolean)
    const exeName = segments.pop() ?? cleanPath
    for (const seg of segments) {
      autoexecLines.push(`cd ${seg}`)
    }
    autoexecLines.push(exeName)
  }

  const cyclesSetting = normalizeDosCycles(options.cycles)

  return [
    '[sdl]',
    'autolock=false',
    'mouse_emulation=integration',
    '',
    '[dosbox]',
    'memsize=32',
    '',
    '[cpu]',
    `cycles=${cyclesSetting}`,
    '',
    '[sblaster]',
    'sbtype=sb16',
    'sbbase=220',
    'irq=7',
    'dma=1',
    'hdma=5',
    '',
    '[autoexec]',
    ...autoexecLines,
    '',
  ].join('\n')
}

export const packageDosZipAsJsDos = (
  zipBytes: Uint8Array,
  input: string | DosboxConfOptions,
): Uint8Array => {
  const options: DosboxConfOptions = typeof input === 'string' ? { executablePath: input } : input

  const rawFiles = unzipSync(zipBytes, {
    filter: (file) => isSafeZipEntry(file.name),
  })
  const entryNames = Object.keys(rawFiles)
  const commonRoot = findCommonRootFolder(entryNames)

  const stripRoot = (path?: string): string | undefined => {
    if (!path) return undefined
    if (path === DOS_PROMPT_SENTINEL) return DOS_PROMPT_SENTINEL
    return commonRoot && path.startsWith(commonRoot) ? path.slice(commonRoot.length) : path
  }

  const outputEntries: Record<string, Uint8Array> = {}
  for (const [name, content] of Object.entries(rawFiles)) {
    if (name.toLowerCase() === '.jsdos/dosbox.conf') continue
    const targetName = stripRoot(name)
    if (targetName) {
      outputEntries[targetName] = content
    }
  }

  outputEntries['.jsdos/dosbox.conf'] = strToU8(
    buildDosboxConf({
      executablePath: stripRoot(options.executablePath),
      customAutoexec: options.customAutoexec,
      mountCdrom: options.mountCdrom,
      cdImagePath: stripRoot(options.cdImagePath),
      cycles: options.cycles,
    }),
  )

  return zipSync(outputEntries, { level: 0 })
}

export const prepareDosBundleBytes = (
  romBytes: Uint8Array,
  fileName: string,
  options: string | PrepareDosBundleOptions = {},
): Uint8Array => {
  const normalized: PrepareDosBundleOptions =
    typeof options === 'string' ? { selectedExecutable: options } : options

  const lower = fileName.toLowerCase()
  const isNativeJsDos = lower.endsWith('.jsdos')
  const hasCustomOverride = Boolean(
    normalized.selectedExecutable ||
      normalized.customAutoexec?.trim() ||
      normalized.mountCdrom ||
      normalized.cycles,
  )

  if (isNativeJsDos && !hasCustomOverride) {
    return romBytes
  }

  const inspection = inspectZipArchive(romBytes, fileName)
  if (inspection.kind === 'jsdos-bundle' && !hasCustomOverride) {
    return romBytes
  }

  const cdImagePath =
    inspection.kind === 'dos-zip' || inspection.kind === 'jsdos-bundle'
      ? inspection.cdImagePath
      : undefined

  const targetExecutable =
    normalized.selectedExecutable ||
    (inspection.kind === 'dos-zip' || inspection.kind === 'jsdos-bundle'
      ? inspection.suggestedExecutable
      : undefined)

  if (!targetExecutable && !normalized.customAutoexec?.trim()) {
    if (isNativeJsDos) return romBytes
    throw new Error("Aucun exécutable MS-DOS (.exe, .bat, .com) détecté dans l'archive.")
  }

  const shouldMountCd =
    normalized.mountCdrom ?? (inspection.kind === 'dos-zip' ? inspection.looksLikeInstaller : false)

  return packageDosZipAsJsDos(romBytes, {
    executablePath: targetExecutable,
    customAutoexec: normalized.customAutoexec,
    mountCdrom: shouldMountCd,
    cdImagePath,
    cycles: normalized.cycles,
  })
}
