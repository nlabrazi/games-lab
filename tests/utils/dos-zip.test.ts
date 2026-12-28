import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  buildDosboxConf,
  computeDosSaveContentSignature,
  DEFAULT_DOS_CYCLES,
  DOS_PROMPT_SENTINEL,
  extractCueBundleEntries,
  extractZipEntry,
  hasMeaningfulDosSaveChanges,
  inspectZipArchive,
  normalizeDosCycles,
  packageCueBundleAsZip,
  packageDosZipAsJsDos,
  parseCueReferencedFiles,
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
    expect(conf).toContain('cycles=auto')
    expect(conf).toContain('LANDS.EXE')
    expect(conf).not.toContain('Lands of Lore')
  })

  it('defaults DOSBox cycles to auto for mobile responsiveness and allows validated per-game presets', () => {
    expect(DEFAULT_DOS_CYCLES).toBe('auto')
    expect(normalizeDosCycles(undefined)).toBe('auto')
    expect(normalizeDosCycles('fixed 15000')).toBe('fixed 15000')
    expect(normalizeDosCycles('malicious\nmount x /')).toBe('auto')

    const customConf = buildDosboxConf({
      executablePath: 'LANDS.EXE',
      cycles: 'fixed 15000',
    })
    expect(customConf).toContain('cycles=fixed 15000')

    const dummyJsDos = zipSync({
      '.jsdos/dosbox.conf': strToU8('[cpu]\ncycles=max\n[autoexec]\nLANDS.EXE\n'),
      'LANDS.EXE': strToU8('MZ'),
    })
    const overridden = prepareDosBundleBytes(dummyJsDos, 'lands.jsdos', {
      cycles: 'fixed 15000',
    })
    const entries = unzipSync(overridden)
    const overriddenConf = entries['.jsdos/dosbox.conf']
    expect(overriddenConf).toBeDefined()
    if (overriddenConf) {
      expect(strFromU8(overriddenConf)).toContain('cycles=fixed 15000')
    }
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

  it('preserves multi-disk and WHDLoad Amiga ZIP archives intact for PUAE', () => {
    const multiDiskZip = zipSync({
      'Turrican (Disk 1).adf': new Uint8Array([1, 2, 3]),
      'Turrican (Disk 2).adf': new Uint8Array([4, 5, 6]),
    })
    const multiResult = inspectZipArchive(multiDiskZip, 'turrican.zip')
    expect(multiResult).toEqual({
      kind: 'amiga-zip',
      diskCount: 2,
      hasWhdloadSlave: false,
    })

    const whdloadZip = zipSync({
      'ShadowOfTheBeast/ShadowOfTheBeast.slave': new Uint8Array([7, 8]),
      'ShadowOfTheBeast/ShadowOfTheBeast.info': new Uint8Array([9]),
    })
    const whdResult = inspectZipArchive(whdloadZip, 'sotb-whdload.zip')
    expect(whdResult).toEqual({
      kind: 'amiga-zip',
      diskCount: 0,
      hasWhdloadSlave: true,
    })

    const singleDiskZip = zipSync({
      'Lemmings.adf': new Uint8Array([10, 11]),
    })
    const singleResult = inspectZipArchive(singleDiskZip, 'lemmings.zip')
    expect(singleResult.kind).toBe('console-rom')
    if (singleResult.kind === 'console-rom') {
      expect(singleResult.systemId).toBe('amiga')
    }
  })

  it('detects CUE+BIN PS1 ZIP bundles without misclassifying as MS-DOS and extracts CUE first', () => {
    const cueContent =
      'FILE "Rayman (Track 1).bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE "Rayman (Track 2).bin" BINARY\n'
    expect(parseCueReferencedFiles(cueContent)).toEqual([
      'rayman (track 1).bin',
      'rayman (track 2).bin',
    ])

    const bundled = packageCueBundleAsZip([
      { fileName: 'Rayman (Track 2).bin', data: new Uint8Array([2, 2]) },
      { fileName: 'Rayman.cue', data: strToU8(cueContent) },
      { fileName: 'Rayman (Track 1).bin', data: new Uint8Array([1, 1]) },
    ])

    const inspected = inspectZipArchive(bundled, 'rayman.zip')
    expect(inspected).toEqual({
      kind: 'cue-bundle',
      cueEntryPath: 'Rayman.cue',
      cueFileName: 'Rayman.cue',
      trackCount: 2,
      systemId: 'ps1',
    })

    const extracted = extractCueBundleEntries(bundled)
    expect(extracted[0]?.fileName).toBe('Rayman.cue')
    expect(extracted.map((e) => e.fileName)).toEqual([
      'Rayman.cue',
      'Rayman (Track 1).bin',
      'Rayman (Track 2).bin',
    ])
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

  it('ignores directory-only DOS changes archives and computes timestamp-independent signatures', async () => {
    const directoryOnlyZip = zipSync({ 'LandsOL/': new Uint8Array(0) })
    expect(hasMeaningfulDosSaveChanges(directoryOnlyZip)).toBe(false)
    expect(await computeDosSaveContentSignature(directoryOnlyZip)).toBeNull()
    expect(hasMeaningfulDosSaveChanges(new Uint8Array([1, 2, 3]))).toBe(false)

    const saveZipA = zipSync({
      'LandsOL/': new Uint8Array(0),
      'LandsOL/_SAVE000.DAT': [strToU8('SAVE-DATA-1'), { mtime: new Date('2026-12-28T10:00:00Z') }],
    })
    const saveZipB = zipSync({
      'LandsOL/_SAVE000.DAT': [strToU8('SAVE-DATA-1'), { mtime: new Date('2026-12-28T11:30:00Z') }],
    })
    const saveZipModified = zipSync({
      'LandsOL/_SAVE000.DAT': [strToU8('SAVE-DATA-2'), { mtime: new Date('2026-12-28T11:30:00Z') }],
    })

    expect(hasMeaningfulDosSaveChanges(saveZipA)).toBe(true)
    const sigA = await computeDosSaveContentSignature(saveZipA)
    const sigB = await computeDosSaveContentSignature(saveZipB)
    const sigMod = await computeDosSaveContentSignature(saveZipModified)
    expect(sigA).toBeTruthy()
    expect(sigA).toBe(sigB)
    expect(sigMod).not.toBe(sigA)
  })
})
