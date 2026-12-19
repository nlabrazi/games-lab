import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  buildDosboxConf,
  DOS_PROMPT_SENTINEL,
  extractZipEntry,
  inspectZipArchive,
  packageDosZipAsJsDos,
  prepareDosBundleBytes,
  rankDosExecutables,
} from '../../app/utils/dos-zip'

describe('dos-zip inspection and bundling', () => {
  it('ranks main game executables ahead of installers and DOS extenders', () => {
    const ranked = rankDosExecutables(
      ['DOOM/SETUP.EXE', 'DOOM/DOS4GW.EXE', 'DOOM/DOOM.EXE', 'DOOM/README.EXE'],
      'doom.zip',
    )
    expect(ranked[0]).toBe('DOOM/DOOM.EXE')
    expect(ranked.at(-1)).not.toBe('DOOM/DOOM.EXE')
  })

  it('detects raw DOS ZIP archives, strips single top-level directory, and generates dosbox.conf', () => {
    const rawZip = zipSync({
      'Lands of Lore (1993)/LANDS.EXE': strToU8('MZ-LANDS'),
      'Lands of Lore (1993)/SETUP.EXE': strToU8('MZ-SETUP'),
      'Lands of Lore (1993)/DATA/GAME.DAT': strToU8('DATA'),
    })

    const inspection = inspectZipArchive(rawZip, 'lands-of-lore.zip')
    expect(inspection.kind).toBe('dos-zip')
    if (inspection.kind !== 'dos-zip') return
    expect(inspection.suggestedExecutable).toBe('Lands of Lore (1993)/LANDS.EXE')
    expect(inspection.executables).toHaveLength(2)

    const bundleBytes = packageDosZipAsJsDos(rawZip, inspection.suggestedExecutable)
    const bundleEntries = unzipSync(bundleBytes)

    // Common root directory with spaces was stripped for DOS 8.3 compatibility
    expect(bundleEntries['LANDS.EXE']).toBeDefined()
    expect(bundleEntries['DATA/GAME.DAT']).toBeDefined()
    const confBytes = bundleEntries['.jsdos/dosbox.conf']
    expect(confBytes).toBeDefined()
    if (!confBytes) return

    const conf = strFromU8(confBytes)
    expect(conf).toContain('mount c .')
    expect(conf).toContain('LANDS.EXE')
    expect(conf).not.toContain('Lands of Lore')
  })

  it('auto-detects and extracts zipped console ROMs cleanly', () => {
    const romBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef])
    const zippedGba = zipSync({
      'Pokemon - Emerald Version (USA).gba': romBytes,
      'readme.txt': strToU8('info'),
    })

    const inspection = inspectZipArchive(zippedGba, 'emerald.zip')
    expect(inspection.kind).toBe('console-rom')
    if (inspection.kind !== 'console-rom') return
    expect(inspection.systemId).toBe('gba')
    expect(inspection.entryName).toBe('Pokemon - Emerald Version (USA).gba')

    const extracted = extractZipEntry(zippedGba, inspection.entryPath)
    expect(extracted).toEqual(romBytes)
  })

  it('generates subdir cd commands when executable lives in a nested folder', () => {
    const conf = buildDosboxConf('BIN/RUN.BAT')
    expect(conf).toContain('cd BIN')
    expect(conf).toContain('RUN.BAT')
  })

  it('keeps native .jsdos untouched when no executable override is passed', () => {
    const dummyJsDos = zipSync({
      '.jsdos/dosbox.conf': strToU8('[autoexec]\nGAME.EXE\n'),
      'GAME.EXE': strToU8('MZ'),
    })
    const prepared = prepareDosBundleBytes(dummyJsDos, 'game.jsdos')
    expect(prepared).toBe(dummyJsDos)
  })

  it('detects installer CD archives, mounts D: CD-ROM, supports DOS prompt and custom autoexec', () => {
    const installerZip = zipSync({
      'INSTALL.EXE': strToU8('MZ-INSTALL'),
      'DISK1.PF': strToU8('DATA1'),
    })

    const inspected = inspectZipArchive(installerZip, 'lands-cd.zip')
    expect(inspected.kind).toBe('dos-zip')
    if (inspected.kind !== 'dos-zip') return
    expect(inspected.looksLikeInstaller).toBe(true)

    const promptConf = buildDosboxConf({
      executablePath: DOS_PROMPT_SENTINEL,
      mountCdrom: true,
    })
    expect(promptConf).toContain('mount c .')
    expect(promptConf).toContain('mount d . -t cdrom')
    expect(promptConf).not.toContain(DOS_PROMPT_SENTINEL)

    const customConf = buildDosboxConf({
      executablePath: 'INSTALL.EXE',
      customAutoexec: 'cd LORE\nLANDS.EXE',
      mountCdrom: true,
    })
    expect(customConf).toContain('mount d . -t cdrom')
    expect(customConf).toContain('cd LORE\nLANDS.EXE')
    expect(customConf).not.toContain('INSTALL.EXE')

    const isoConf = buildDosboxConf({
      executablePath: 'GAME.EXE',
      cdImagePath: 'GAME.ISO',
    })
    expect(isoConf).toContain('imgmount d "GAME.ISO" -t iso')
  })
})
