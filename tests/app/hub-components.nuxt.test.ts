import 'fake-indexeddb/auto'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppFooter from '../../app/components/AppFooter.vue'
import CloudSyncDialog from '../../app/components/CloudSyncDialog.vue'
import ConsoleShelf from '../../app/components/ConsoleShelf.vue'
import EditGameDialog from '../../app/components/EditGameDialog.vue'
import HelpFaqDialog from '../../app/components/HelpFaqDialog.vue'
import HubSettingsDialog from '../../app/components/HubSettingsDialog.vue'
import LibraryGameCard from '../../app/components/LibraryGameCard.vue'
import StorageMeter from '../../app/components/StorageMeter.vue'
import type { LibraryGame } from '../../app/types/emulator'
import { GAMES_LAB_DB_NAME } from '../../app/utils/rom-storage'

const clearDb = () =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(GAMES_LAB_DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })

const sampleGames: LibraryGame[] = [
  {
    id: 'a'.repeat(64),
    gameHash: 'a'.repeat(64),
    title: 'Super Metroid',
    fileName: 'Super Metroid.sfc',
    systemId: 'snes',
    sizeBytes: 3 * 1024 * 1024,
    addedAt: '2026-12-18T10:00:00.000Z',
    lastPlayedAt: '2026-12-18T12:00:00.000Z',
    favorite: true,
    storageBackend: 'opfs',
    romAvailable: true,
    cloudSaveSlots: ['sram'],
    playTimeSeconds: 600,
  },
  {
    id: 'b'.repeat(64),
    gameHash: 'b'.repeat(64),
    title: 'Pokemon Emerald',
    fileName: 'Pokemon Emerald.gba',
    systemId: 'gba',
    sizeBytes: 16 * 1024 * 1024,
    addedAt: '2026-12-18T11:00:00.000Z',
    lastPlayedAt: null,
    favorite: false,
    storageBackend: 'cloud',
    romAvailable: false,
    cloudSaveSlots: ['sram', 'slot-1'],
    playTimeSeconds: 0,
  },
]

describe('ConsoleShelf', () => {
  it('renders only active console filters with counts and supports click and keyboard navigation', async () => {
    const wrapper = await mountSuspended(ConsoleShelf, {
      props: {
        games: sampleGames,
        channel: 'all',
      },
    })

    const tabs = wrapper.findAll('button[role="tab"]')
    // Tous + GBA + SNES (only active systems in sampleGames)
    expect(tabs.length).toBe(3)
    expect(wrapper.text()).toContain('Tous')
    expect(wrapper.text()).toContain('GBA')
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).not.toContain('PS1')

    // Click GBA tab (index 1: all, gba, snes)
    await tabs[1]?.trigger('click')
    expect(wrapper.emitted('update:channel')?.[0]).toEqual(['gba'])

    // Keyboard ArrowRight from index 1 -> snes
    await tabs[1]?.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:channel')?.[1]).toEqual(['snes'])

    // Keyboard Home -> all
    await tabs[2]?.trigger('keydown', { key: 'Home' })
    expect(wrapper.emitted('update:channel')?.[2]).toEqual(['all'])

    wrapper.unmount()
  })
})

describe('LibraryGameCard', () => {
  it('renders poster tile with console badge, cloud save indicator, and contextual action menu', async () => {
    const firstGame = sampleGames[0]
    expect(firstGame).toBeDefined()
    if (!firstGame) return

    const wrapper = await mountSuspended(LibraryGameCard, {
      props: {
        game: firstGame,
      },
    })

    expect(wrapper.text()).toContain('Super Metroid')
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).toContain('☁ 1')
    expect(wrapper.find('img').attributes('src')).toContain('thumbnails.libretro.com')

    // Open contextual menu
    const menuTrigger = wrapper.find('button[aria-label="Options pour Super Metroid"]')
    await menuTrigger.trigger('click')
    expect(wrapper.find('[role="menu"]').exists()).toBe(true)

    // Toggle favorite from menu
    const favItem = wrapper.findAll('[role="menuitem"]').find((b) => b.text().includes('favoris'))
    await favItem?.trigger('click')
    expect(wrapper.emitted('toggleFavorite')?.[0]).toEqual([firstGame.gameHash])

    // Re-open menu and trigger edit
    await menuTrigger.trigger('click')
    const editItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Fiche & jaquette'))
    await editItem?.trigger('click')
    expect(wrapper.emitted('edit')?.[0]?.[0]).toMatchObject({ gameHash: firstGame.gameHash })

    // Re-open menu and confirm delete (ROM + saves)
    await menuTrigger.trigger('click')
    const deleteItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Supprimer'))
    await deleteItem?.trigger('click')
    expect(wrapper.text()).toContain('Supprimer ce jeu ?')

    const romAndSavesBtn = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('ROM + saves'))
    await romAndSavesBtn?.trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([firstGame.gameHash, true, false])

    wrapper.unmount()
  })

  it('renders cloud-only poster tile, emits requestRom on click, and removes cloud entry via menu', async () => {
    const cloudGame = sampleGames[1]
    expect(cloudGame).toBeDefined()
    if (!cloudGame) return

    const wrapper = await mountSuspended(LibraryGameCard, {
      props: {
        game: cloudGame,
      },
    })

    expect(wrapper.text()).toContain('ROM à charger')

    await wrapper.find('button.card-link').trigger('click')
    expect(wrapper.emitted('requestRom')?.[0]?.[0]).toMatchObject({ gameHash: cloudGame.gameHash })

    await wrapper.find('button[aria-label="Options pour Pokemon Emerald"]').trigger('click')
    const deleteItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Retirer du cloud'))
    await deleteItem?.trigger('click')
    const confirmCloudDelete = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes("Retirer l'historique"))
    await confirmCloudDelete?.trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([cloudGame.gameHash, false, true])

    wrapper.unmount()
  })
})

describe('HubSettingsDialog', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await clearDb()
  })

  it('switches tabs (Cloud, BIOS, Stockage, Aide), handles cloud login and local BIOS import/delete', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/session')) {
        return new Response(JSON.stringify({ configured: true, authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/auth/login')) {
        return new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/bios/')) {
        return new Response(JSON.stringify({ files: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ games: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const wrapper = await mountSuspended(HubSettingsDialog, {
      props: {
        open: false,
        tab: 'cloud',
        localGamesCount: 2,
        storage: {
          usageBytes: 10 * 1024 * 1024,
          quotaBytes: 100 * 1024 * 1024,
          libraryBytes: 9 * 1024 * 1024,
          persisted: true,
        },
      },
    })

    const dialogEl = wrapper.find('dialog').element as HTMLDialogElement
    dialogEl.showModal = vi.fn(() => dialogEl.setAttribute('open', ''))
    dialogEl.close = vi.fn(() => {
      dialogEl.removeAttribute('open')
      dialogEl.dispatchEvent(new Event('close'))
    })

    await wrapper.setProps({ open: true })
    await vi.waitFor(() => {
      expect(wrapper.find('input[type="password"]').exists()).toBe(true)
    })

    // Unlock cloud
    await wrapper.find('input[type="password"]').setValue('secret123')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Session cloud active')
    })

    // Switch to BIOS tab and import/delete PS1 BIOS
    await wrapper.find('#settings-tab-bios').trigger('click')
    const biosInput = wrapper.find(
      'input[aria-label="Importer un fichier BIOS PlayStation (optionnel)"]',
    )
    const biosFile = new File([new Uint8Array([1, 2, 3, 4])], 'scph5501.bin')
    Object.defineProperty(biosInput.element, 'files', { value: [biosFile], configurable: true })
    await biosInput.trigger('change')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('scph5501.bin')
    })

    await wrapper.find('button[aria-label="Supprimer le BIOS scph5501.bin"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('retiré de cet appareil')
    })

    // Switch to Storage tab
    await wrapper.find('#settings-tab-storage').trigger('click')
    expect(wrapper.text()).toContain('2 jeux')
    expect(wrapper.text()).toContain('Persistant')

    // Switch to Help tab via keyboard End
    await wrapper.find('#settings-tab-cloud').trigger('keydown', { key: 'End' })
    expect(wrapper.text()).toContain('Clavier AZERTY (FR)')
    expect(wrapper.findAll('details').length).toBeGreaterThanOrEqual(4)

    wrapper.unmount()
  })
})

describe('EditGameDialog', () => {
  it('edits title, brief description, and cover URL', async () => {
    const firstGame = sampleGames[0]
    expect(firstGame).toBeDefined()
    if (!firstGame) return

    const wrapper = await mountSuspended(EditGameDialog, {
      props: { open: false, game: firstGame },
    })

    const dialogEl = wrapper.find('dialog').element as HTMLDialogElement
    dialogEl.showModal = vi.fn(() => dialogEl.setAttribute('open', ''))
    dialogEl.close = vi.fn(() => {
      dialogEl.removeAttribute('open')
      dialogEl.dispatchEvent(new Event('close'))
    })

    await wrapper.setProps({ open: true })
    const inputs = wrapper.findAll('input[type="text"]')
    await inputs[0]?.setValue('Super Metroid Redux')
    await wrapper.find('textarea').setValue('Mon meilleur run 100%')
    await inputs[1]?.setValue('https://example.com/metroid.png')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('save')?.[0]).toEqual([
      firstGame.gameHash,
      {
        title: 'Super Metroid Redux',
        description: 'Mon meilleur run 100%',
        coverUrl: 'https://example.com/metroid.png',
      },
    ])

    wrapper.unmount()
  })

  it('searches metadata candidates and applies selected IGDB HD cover, year, and genres', async () => {
    const firstGame = sampleGames[0]
    expect(firstGame).toBeDefined()
    if (!firstGame) return

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          found: true,
          provider: 'igdb',
          candidates: [
            {
              id: 'igdb:1103',
              title: 'Super Metroid',
              description: 'Action-adventure classic on Super Nintendo.',
              coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1met.jpg',
              releaseYear: 1994,
              genres: ['Adventure', 'Platform'],
              source: 'igdb',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const wrapper = await mountSuspended(EditGameDialog, {
      props: { open: false, game: firstGame },
    })

    const dialogEl = wrapper.find('dialog').element as HTMLDialogElement
    dialogEl.showModal = vi.fn(() => dialogEl.setAttribute('open', ''))
    dialogEl.close = vi.fn(() => {
      dialogEl.removeAttribute('open')
      dialogEl.dispatchEvent(new Event('close'))
    })

    await wrapper.setProps({ open: true })
    const searchBtn = wrapper.findAll('button').find((b) => b.text().includes('Identifier'))
    await searchBtn?.trigger('click')

    await vi.waitFor(() => {
      expect(wrapper.find('[role="option"]').exists()).toBe(true)
      expect(wrapper.text()).toContain('1994')
      expect(wrapper.text()).toContain('IGDB')
    })

    await wrapper.find('[role="option"]').trigger('click')
    await wrapper.find('form').trigger('submit')

    expect(wrapper.emitted('save')?.[0]).toEqual([
      firstGame.gameHash,
      {
        title: 'Super Metroid',
        description: 'Action-adventure classic on Super Nintendo.',
        coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big/co1met.jpg',
        releaseYear: 1994,
        genres: ['Adventure', 'Platform'],
      },
    ])

    vi.restoreAllMocks()
    wrapper.unmount()
  })
})

describe('StorageMeter', () => {
  it('renders storage metrics and persistent badge', async () => {
    const wrapper = await mountSuspended(StorageMeter, {
      props: {
        gamesCount: 2,
        storage: {
          usageBytes: 20 * 1024 * 1024,
          quotaBytes: 200 * 1024 * 1024,
          libraryBytes: 19 * 1024 * 1024,
          persisted: true,
        },
      },
    })

    expect(wrapper.text()).toContain('Persistant')
    expect(wrapper.text()).toContain('2 jeux')
    expect(wrapper.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('10')

    wrapper.unmount()
  })
})

describe('CloudSyncDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('handles password login flow and triggers cloud library sync cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/session')) {
        return new Response(JSON.stringify({ configured: true, authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/auth/login')) {
        return new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ games: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const wrapper = await mountSuspended(CloudSyncDialog, {
      props: { open: false },
    })

    const dialogEl = wrapper.find('dialog').element as HTMLDialogElement
    dialogEl.showModal = vi.fn(() => {
      dialogEl.setAttribute('open', '')
    })
    dialogEl.close = vi.fn(() => {
      dialogEl.removeAttribute('open')
      dialogEl.dispatchEvent(new Event('close'))
    })

    await wrapper.setProps({ open: true })
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith('/api/auth/session', { cache: 'no-store' })
      expect(wrapper.find('input[type="password"]').exists()).toBe(true)
    })

    await wrapper.find('input[type="password"]').setValue('secret123')
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/login',
        expect.objectContaining({ method: 'POST' }),
      )
      expect(fetchSpy).toHaveBeenCalledWith('/api/library', { cache: 'no-store' })
    })

    wrapper.unmount()
  })
})

describe('HelpFaqDialog & AppFooter', () => {
  it('renders keyboard AZERTY/QWERTY guide, BYOR summary, and FAQ accordion items', async () => {
    const wrapper = await mountSuspended(HelpFaqDialog, {
      props: { open: false },
    })

    const dialogEl = wrapper.find('dialog').element as HTMLDialogElement
    dialogEl.showModal = vi.fn(() => dialogEl.setAttribute('open', ''))
    dialogEl.close = vi.fn(() => {
      dialogEl.removeAttribute('open')
      dialogEl.dispatchEvent(new Event('close'))
    })

    await wrapper.setProps({ open: true })
    expect(wrapper.text()).toContain('Aide, Contrôles & FAQ')
    expect(wrapper.text()).toContain('Clavier AZERTY (FR)')
    expect(wrapper.text()).toContain('W / X')
    expect(wrapper.findAll('details').length).toBeGreaterThanOrEqual(4)

    await wrapper.find('button[aria-label="Fermer l\'aide et la FAQ"]').trigger('click')
    expect(dialogEl.close).toHaveBeenCalledTimes(1)

    wrapper.unmount()
  })

  it('emits help and cloud sync actions from AppFooter icon controls', async () => {
    const wrapper = await mountSuspended(AppFooter)
    expect(wrapper.text()).toContain('Games Lab')
    expect(wrapper.text()).toContain('BYOR')

    await wrapper.find('button[aria-label="Aide, contrôles et FAQ"]').trigger('click')
    expect(wrapper.emitted('openHelp')).toHaveLength(1)

    await wrapper.find('button[aria-label="Ouvrir Sync Cloud"]').trigger('click')
    expect(wrapper.emitted('openCloudSync')).toHaveLength(1)

    wrapper.unmount()
  })
})
