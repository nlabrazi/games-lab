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

describe('Home Hub (pages/index.vue) + CRT TV Lounge & Cloud History', () => {
  beforeEach(async () => {
    await clearDb()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await clearDb()
  })

  it('switches console CRT channels, imports local ROMs, toggles favorites, edits, searches, and deletes', async () => {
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
      expect(wrapper.text()).toContain('Salon Multi-Consoles')
    })

    // Zap TV to SNES channel
    await wrapper.find('#console-tab-snes').trigger('click')
    expect(wrapper.text()).toContain('Prêt pour Super Nintendo')
    expect(wrapper.text()).toContain('CH-04')

    // Zap back to AV-0 All
    await wrapper.find('#console-tab-all').trigger('click')

    const input = wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]')
      .element as HTMLInputElement
    const snesRom = new File([new Uint8Array([1, 2, 3, 4])], 'Chrono_Trigger_(USA).sfc')
    const badFile = new File([new Uint8Array([9, 9])], 'notes.txt')
    Object.defineProperty(input, 'files', { value: [snesRom, badFile], configurable: true })
    await wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]').trigger('change')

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

  it('displays authenticated cloud history games and relinks a local ROM on demand', async () => {
    const cloudHash = 'c'.repeat(64)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/session')) {
        return new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/library')) {
        return new Response(
          JSON.stringify({
            games: [
              {
                gameHash: cloudHash,
                title: 'Donkey Kong Country',
                systemId: 'snes',
                fileName: 'DKC.sfc',
                sizeBytes: 4_194_304,
                description: 'Plateforme culte de Rare.',
                favorite: false,
                addedAt: '2026-12-18T10:00:00.000Z',
                lastPlayedAt: '2026-12-19T08:00:00.000Z',
                playTimeSeconds: 900,
                updatedAt: '2026-12-19T08:00:00.000Z',
                cloudSaveSlots: ['sram'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ found: false, description: '' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const wrapper = await mountSuspended(IndexPage)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Donkey Kong Country')
      expect(wrapper.text()).toContain('ROM à charger')
    })

    // Trigger relink flow with a different ROM revision -> imports & shows clear mismatch notice
    const relinkInput = wrapper.find(
      'input[aria-label="Charger la ROM locale pour le jeu sélectionné"]',
    )
    const clickSpy = vi.spyOn(relinkInput.element as HTMLInputElement, 'click')
    await wrapper.find('button.card-link').trigger('click')
    expect(clickSpy).toHaveBeenCalledTimes(1)

    const romFile = new File([new Uint8Array([7, 8, 9, 10])], 'DKC_EU.sfc')
    Object.defineProperty(relinkInput.element, 'files', { value: [romFile], configurable: true })
    await relinkInput.trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('empreinte diffère')
      expect(wrapper.text()).toContain('Lancer quand même')
    })

    wrapper.unmount()
  })
})
