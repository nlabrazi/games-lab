import { strToU8, unzipSync, zipSync } from 'fflate'
import { detectSystemFromFileName } from '~/data/systems'
import type { SystemId } from '~/types/emulator'

const DOS_EXECUTABLE_PATTERN = /\.(exe|bat|com)$/i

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
    }
  | {
      kind: 'dos-zip'
      executables: string[]
      suggestedExecutable: string
    }
  | {
      kind: 'console-rom'
      entryPath: string
      entryName: string
      systemId: SystemId
    }
  | {
      kind: 'unknown'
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

  // Prefer shallower paths (root or single top folder)
  if (parts.length === 1) score += 20
  else if (parts.length === 2) score += 12
  else score -= (parts.length - 2) * 8

  // Strong boost if executable name matches archive name
  if (exeNorm && archiveNorm && (archiveNorm.includes(exeNorm) || exeNorm.includes(archiveNorm))) {
    score += 45
  }

  // Prefer explicit launcher .bat files
  if (extLower === '.bat' && LAUNCHER_BAT_HINTS.includes(baseLower)) {
    score += 30
  } else if (extLower === '.exe') {
    score += 10
  } else if (extLower === '.bat') {
    score += 8
  } else if (extLower === '.com') {
    score += 4
  }

  // Penalize installers, sound configs, DOS extenders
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

export const inspectZipArchive = (
  zipBytes: Uint8Array,
  archiveFileName: string,
): ZipInspectionResult => {
  const entries = listZipEntries(zipBytes)
  const hasJsDosConf = entries.some((entry) => entry.toLowerCase() === '.jsdos/dosbox.conf')
  const executables = rankDosExecutables(entries, archiveFileName)

  if (hasJsDosConf) {
    return {
      kind: 'jsdos-bundle',
      executables,
      suggestedExecutable: executables[0],
    }
  }

  // Check for console ROM inside zip when no DOS executables exist
  if (executables.length === 0) {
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

  const suggested = executables[0]
  if (!suggested) return { kind: 'unknown' }

  return {
    kind: 'dos-zip',
    executables,
    suggestedExecutable: suggested,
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

export const buildDosboxConf = (executablePath: string): string => {
  const cleanPath = executablePath.replace(/\\/g, '/').replace(/^\/+/, '')
  const segments = cleanPath.split('/').filter(Boolean)
  const exeName = segments.pop() ?? cleanPath
  const dirSegments = segments

  const autoexecLines = ['mount c .', 'c:']
  for (const seg of dirSegments) {
    autoexecLines.push(`cd ${seg}`)
  }
  autoexecLines.push(exeName)

  return [
    '[sdl]',
    'autolock=false',
    'mouse_emulation=integration',
    '',
    '[dosbox]',
    'memsize=32',
    '',
    '[cpu]',
    'cycles=max',
    '',
    '[sblaster]',
    'sbtype=sb16',
    '',
    '[autoexec]',
    ...autoexecLines,
    '',
  ].join('\n')
}

export const packageDosZipAsJsDos = (zipBytes: Uint8Array, executablePath: string): Uint8Array => {
  const rawFiles = unzipSync(zipBytes, {
    filter: (file) => isSafeZipEntry(file.name),
  })
  const entryNames = Object.keys(rawFiles)
  const commonRoot = findCommonRootFolder(entryNames)

  const outputEntries: Record<string, Uint8Array> = {}
  for (const [name, content] of Object.entries(rawFiles)) {
    if (name.toLowerCase() === '.jsdos/dosbox.conf') continue
    const targetName =
      commonRoot && name.startsWith(commonRoot) ? name.slice(commonRoot.length) : name
    if (targetName) {
      outputEntries[targetName] = content
    }
  }

  const effectiveExecPath =
    commonRoot && executablePath.startsWith(commonRoot)
      ? executablePath.slice(commonRoot.length)
      : executablePath

  outputEntries['.jsdos/dosbox.conf'] = strToU8(buildDosboxConf(effectiveExecPath))

  // Store uncompressed (level 0) in memory for instant startup on mobile devices
  return zipSync(outputEntries, { level: 0 })
}

export const prepareDosBundleBytes = (
  romBytes: Uint8Array,
  fileName: string,
  selectedExecutable?: string,
): Uint8Array => {
  const lower = fileName.toLowerCase()
  const isNativeJsDos = lower.endsWith('.jsdos')

  if (isNativeJsDos && !selectedExecutable) {
    return romBytes
  }

  const inspection = inspectZipArchive(romBytes, fileName)
  if (inspection.kind === 'jsdos-bundle' && !selectedExecutable) {
    return romBytes
  }

  const targetExecutable =
    selectedExecutable ||
    (inspection.kind === 'dos-zip' || inspection.kind === 'jsdos-bundle'
      ? inspection.suggestedExecutable
      : undefined)

  if (!targetExecutable) {
    if (isNativeJsDos) return romBytes
    throw new Error("Aucun exécutable MS-DOS (.exe, .bat, .com) détecté dans l'archive.")
  }

  return packageDosZipAsJsDos(romBytes, targetExecutable)
}
