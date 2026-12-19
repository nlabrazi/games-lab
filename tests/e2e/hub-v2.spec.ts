import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

test.describe('Games Lab V2 — CRT Lounge, BYOR Hub & Security', () => {
  test('switches CRT console channels, imports local ROMs, persists across reload, and opens player route', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'networkidle' })

    await expect(page.getByRole('heading', { name: 'Games Lab' })).toBeVisible()
    await expect(page.getByText('Charge tes propres jeux (BYOR)')).toBeVisible()
    await expect(page.getByRole('button', { name: /Se connecter/ })).toBeVisible()

    // Zap CRT TV to Super Nintendo channel and verify ambient TV readout
    await page.getByRole('tab', { name: /SNES/ }).click()
    await expect(page.getByRole('heading', { name: 'Super Nintendo', exact: true })).toBeVisible()
    await expect(page.getByText('Prêt pour Super Nintendo')).toBeVisible()

    // Zap to PlayStation 1 channel and verify optional local OPFS BIOS import/remove
    await page.getByRole('tab', { name: /PS1/ }).click()
    await expect(page.getByRole('heading', { name: 'PlayStation', exact: true })).toBeVisible()
    const biosInput = page.getByLabel('Importer un fichier BIOS PlayStation (optionnel)')
    await biosInput.setInputFiles({
      name: 'scph5501.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('PS1-DUMMY-BIOS-BYTES'),
    })
    await expect(page.getByText('scph5501.bin', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Supprimer le BIOS scph5501.bin' }).click()
    await expect(page.getByText('scph5501.bin', { exact: true })).toHaveCount(0)

    // Zap back to AV-0 Tous
    await page.getByRole('tab', { name: /Tous/ }).click()

    const fileInput = page.getByLabel('Sélectionner des fichiers de jeux')
    await fileInput.setInputFiles([
      {
        name: 'Super_Mario_World_(USA).sfc',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('SNES-DUMMY-ROM-CONTENT-123456'),
      },
      {
        name: 'Pokemon_Emerald.gba',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('GBA-DUMMY-ROM-CONTENT-ABCDEF'),
      },
    ])

    await expect(page.getByRole('heading', { name: 'Super Mario World' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Pokemon Emerald' })).toBeVisible()

    // Filter by GBA system channel
    await page.getByRole('tab', { name: /GBA/ }).click()
    await expect(page.getByRole('heading', { name: 'Pokemon Emerald' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Super Mario World' })).toHaveCount(0)

    await page.getByRole('tab', { name: /Tous/ }).click()

    // Persistence across page reload (OPFS / IndexedDB)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Super Mario World' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Pokemon Emerald' })).toBeVisible()

    // Open Help & FAQ modal dialog and inspect controls/FAQ
    await page.getByRole('button', { name: "Ouvrir l'aide, les contrôles et la FAQ" }).click()
    await expect(page.getByRole('heading', { name: /Aide, Contrôles & FAQ/ })).toBeVisible()
    await expect(page.getByText('Clavier AZERTY (FR)')).toBeVisible()
    await page.getByRole('button', { name: "Fermer l'aide et la FAQ" }).click()

    // Edit game tile description and verify it renders on the card
    await page.getByRole('button', { name: 'Modifier la fiche du jeu' }).first().click()
    await expect(page.getByRole('heading', { name: 'Éditer la fiche' })).toBeVisible()
    await page.locator('dialog.edit-game-dialog textarea').fill('Chef-d’œuvre 16-bit testé en E2E')
    await page.getByRole('button', { name: 'Enregistrer la fiche' }).click()
    await expect(page.getByText('Chef-d’œuvre 16-bit testé en E2E')).toBeVisible()

    // Verify footer is rendered
    await expect(page.getByRole('navigation', { name: 'Liens de pied de page' })).toBeVisible()

    // Open Cloud Sync modal dialog and dismiss
    await page
      .getByRole('banner')
      .getByRole('button', { name: /Sync Cloud|Cloud actif/ })
      .click()
    await expect(page.getByRole('heading', { name: 'Sync Cloud' })).toBeVisible()
    await page.getByRole('button', { name: 'Fermer la fenêtre Sync Cloud' }).click()

    // Navigate to unified player route by clicking the tile title link
    await page.getByRole('link', { name: 'Super Mario World' }).click()
    await expect(page).toHaveURL(/\/play\/[a-f0-9]{64}$/)
    await expect(page.getByRole('link', { name: 'Retour au hub' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Saves/ })).toBeVisible()
    await expect(
      page.getByRole('button', { name: "Afficher l'aide et les contrôles" }),
    ).toBeVisible()
  })

  test('imports raw MS-DOS ZIP archive, selects main executable, and exposes switcher in player', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'networkidle' })

    const rawDosZip = zipSync({
      'DOOM/SETUP.EXE': strToU8('MZ-SETUP'),
      'DOOM/DOOM.EXE': strToU8('MZ-DOOM'),
    })

    const fileInput = page.getByLabel('Sélectionner des fichiers de jeux')
    await fileInput.setInputFiles({
      name: 'doom.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(rawDosZip),
    })

    await expect(page.getByRole('heading', { name: 'doom' })).toBeVisible()

    await page.getByRole('button', { name: 'Modifier la fiche du jeu' }).click()
    const exeSelect = page.getByLabel('Exécutable MS-DOS de démarrage')
    await expect(exeSelect).toHaveValue('DOOM/DOOM.EXE')
    await page.getByRole('button', { name: "Fermer l'édition de la fiche" }).click()

    await page.getByRole('link', { name: 'doom' }).click()
    await expect(page).toHaveURL(/\/play\/[a-f0-9]{64}$/)
    await expect(page.getByLabel("Choisir l'exécutable MS-DOS")).toHaveValue('DOOM/DOOM.EXE')
  })

  test('blocks unauthenticated access to /api/saves and /api/library endpoints', async ({
    request,
  }) => {
    const res = await request.get('/api/saves')
    expect([401, 503]).toContain(res.status())

    const putRes = await request.put('/api/saves/0123456789abcdef0123456789abcdef/sram', {
      data: Buffer.from('unauthorized-payload'),
    })
    expect([401, 503]).toContain(putRes.status())

    const libGet = await request.get('/api/library')
    expect([401, 503]).toContain(libGet.status())

    const libPut = await request.put('/api/library', {
      data: { games: [] },
    })
    expect([401, 503]).toContain(libPut.status())
  })
})
