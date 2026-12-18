import { expect, test } from '@playwright/test'

test.describe('Games Lab V2 — BYOR Hub & Security', () => {
  test('imports local ROMs, persists library across reload, filters, and opens player route', async ({
    page,
  }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Games Lab' })).toBeVisible()
    await expect(page.getByText('Charge tes propres jeux (BYOR)')).toBeVisible()

    const fileInput = page.locator('input[type="file"]')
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

    // Filter by GBA system
    await page.getByRole('tab', { name: /GBA/ }).click()
    await expect(page.getByRole('heading', { name: 'Pokemon Emerald' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Super Mario World' })).toHaveCount(0)

    await page.getByRole('tab', { name: /Tous/ }).click()

    // Persistence across page reload (OPFS / IndexedDB)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Super Mario World' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Pokemon Emerald' })).toBeVisible()

    // Open Cloud Sync modal dialog and dismiss
    await page.getByRole('button', { name: /Sync Cloud|Cloud actif/ }).click()
    await expect(page.getByRole('heading', { name: 'Sync Cloud' })).toBeVisible()
    await page.getByRole('button', { name: 'Fermer la fenêtre Sync Cloud' }).click()

    // Navigate to unified player route
    await page.getByRole('link', { name: /Jouer/ }).first().click()
    await expect(page).toHaveURL(/\/play\/[a-f0-9]{64}$/)
    await expect(page.getByRole('link', { name: 'Retour au hub' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Saves/ })).toBeVisible()
  })

  test('blocks unauthenticated access to /api/saves endpoints', async ({ request }) => {
    const res = await request.get('/api/saves')
    expect([401, 503]).toContain(res.status())

    const putRes = await request.put('/api/saves/0123456789abcdef0123456789abcdef/sram', {
      data: Buffer.from('unauthorized-payload'),
    })
    expect([401, 503]).toContain(putRes.status())
  })
})
