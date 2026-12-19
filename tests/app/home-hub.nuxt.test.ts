import 'fake-indexeddb/auto'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import IndexPage from '../../app/pages/index.vue'
import { GAMES_LAB_DB_NAME } from '../../app/utils/rom-storage'

const clearDb = () =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(GAMES_LAB_DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })

describe('Home Hub (pages/index.vue) + useLibrary', () => {
  beforeEach(async () => {
    await clearDb()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await clearDb()
  })

  it('imports ROMs into local library, filters them, toggles favorites, and deletes them', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/game-info')) {
        return new Response(
          JSON.stringify({
            found: true,
            description:
              'Chrono Trigger est un jeu vidéo de rôle développé par Square sur Super Nintendo.',
            source: 'wikipedia-fr',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ configured: false, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const wrapper = await mountSuspended(IndexPage)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Charge tes propres jeux (BYOR)')
    })

    const input = wrapper.find('input[type="file"]').element as HTMLInputElement
    const snesRom = new File([new Uint8Array([1, 2, 3, 4])], 'Chrono_Trigger_(USA).sfc')
    const badFile = new File([new Uint8Array([9, 9])], 'notes.txt')
    Object.defineProperty(input, 'files', { value: [snesRom, badFile], configurable: true })
    await wrapper.find('input[type="file"]').trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger')
      expect(wrapper.text()).toContain('notes.txt')
    })

    // Toggle favorite
    const favBtn = wrapper.find('button[aria-label="Ajouter aux favoris"]')
    await favBtn.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Favoris (1)')
    })

    // Edit tile metadata via EditGameDialog
    const dialogs = wrapper.findAll('dialog')
    for (const d of dialogs) {
      const el = d.element as HTMLDialogElement
      el.showModal = vi.fn(() => el.setAttribute('open', ''))
      el.close = vi.fn(() => {
        el.removeAttribute('open')
        el.dispatchEvent(new Event('close'))
      })
    }

    await wrapper.find('button[aria-label="Modifier la fiche du jeu"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('dialog.edit-game-dialog input[type="text"]').exists()).toBe(true)
    })
    await wrapper.find('dialog.edit-game-dialog input[type="text"]').setValue('Chrono Trigger FR')
    await wrapper.find('dialog.edit-game-dialog textarea').setValue('RPG temporel culte')
    await wrapper.find('dialog.edit-game-dialog form').trigger('submit')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger FR')
      expect(wrapper.text()).toContain('RPG temporel culte')
    })

    // Search miss & match
    await wrapper.find('input[type="search"]').setValue('Inexistant')
    expect(wrapper.text()).toContain('Aucun jeu ne correspond')
    await wrapper.find('input[type="search"]').setValue('')
    expect(wrapper.text()).toContain('Chrono Trigger FR')

    // Delete game
    await wrapper.find('button[aria-label="Supprimer le jeu de l\'appareil"]').trigger('click')
    const confirmBtn = wrapper.findAll('button').find((b) => b.text().includes('ROM seule'))
    await confirmBtn?.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Charge tes propres jeux (BYOR)')
    })

    wrapper.unmount()
  })
})
