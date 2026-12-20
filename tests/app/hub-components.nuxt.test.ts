import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppFooter from '../../app/components/AppFooter.vue'
import CloudSyncDialog from '../../app/components/CloudSyncDialog.vue'
import ConsoleShelf from '../../app/components/ConsoleShelf.vue'
import EditGameDialog from '../../app/components/EditGameDialog.vue'
import HelpFaqDialog from '../../app/components/HelpFaqDialog.vue'
import LibraryGameCard from '../../app/components/LibraryGameCard.vue'
import RetroTvStage from '../../app/components/RetroTvStage.vue'
import StorageMeter from '../../app/components/StorageMeter.vue'
import { getChannelTheme } from '../../app/data/systems'
import type { LibraryGame } from '../../app/types/emulator'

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
  it('renders all console channels with counts and supports click and keyboard navigation', async () => {
    const wrapper = await mountSuspended(ConsoleShelf, {
      props: {
        games: sampleGames,
        channel: 'all',
      },
    })

    const tabs = wrapper.findAll('button[role="tab"]')
    expect(tabs.length).toBe(18)
    expect(wrapper.text()).toContain('AV-0')
    expect(wrapper.text()).toContain('CH-04')
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).toContain('PS1')
    expect(wrapper.text()).toContain('ARC')
    expect(wrapper.text()).toContain('AMI')
    expect(wrapper.text()).toContain('VGA')

    // Click GBA tab (index 3: all, gb, gbc, gba)
    await tabs[3]?.trigger('click')
    expect(wrapper.emitted('update:channel')?.[0]).toEqual(['gba'])

    // Keyboard ArrowRight from index 0 -> gb
    await tabs[0]?.trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:channel')?.[1]).toEqual(['gb'])

    // Keyboard End -> dos
    await tabs[0]?.trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('update:channel')?.[2]).toEqual(['dos'])

    wrapper.unmount()
  })
})

describe('RetroTvStage', () => {
  it('displays console channel OSD, toggles CRT scanlines, zaps channels, and updates search', async () => {
    const wrapper = await mountSuspended(RetroTvStage, {
      props: {
        theme: getChannelTheme('snes'),
        authenticated: true,
        totalChannelGames: 2,
        favoriteCount: 1,
        onlyFavorites: false,
        searchQuery: '',
      },
      slots: {
        default: '<p>Contenu TV test</p>',
      },
    })

    expect(wrapper.text()).toContain('CH-04')
    expect(wrapper.text()).toContain('Super Nintendo')
    expect(wrapper.text()).toContain('Contenu TV test')
    expect(wrapper.text()).toContain('Favoris (1)')

    // Channel zapper buttons
    await wrapper.find('button[aria-label="Chaîne précédente"]').trigger('click')
    expect(wrapper.emitted('prevChannel')).toHaveLength(1)

    await wrapper.find('button[aria-label="Chaîne suivante"]').trigger('click')
    expect(wrapper.emitted('nextChannel')).toHaveLength(1)

    // Toggle CRT scanlines
    const crtBtn = wrapper.find('button[aria-label="Basculer l\'effet CRT"]')
    expect(crtBtn.attributes('aria-pressed')).toBe('true')
    await crtBtn.trigger('click')
    expect(crtBtn.attributes('aria-pressed')).toBe('false')

    // Search & favorites
    await wrapper.find('input[type="search"]').setValue('Metroid')
    expect(wrapper.emitted('update:searchQuery')?.[0]).toEqual(['Metroid'])

    wrapper.unmount()
  })
})

describe('LibraryGameCard', () => {
  it('renders local ROM tile with cloud save badge, favorite toggle, edit trigger, and delete confirmation', async () => {
    const firstGame = sampleGames[0]
    expect(firstGame).toBeDefined()
    if (!firstGame) return

    const wrapper = await mountSuspended(LibraryGameCard, {
      props: {
        game: {
          ...firstGame,
          description: 'Exploration spatiale culte sur SNES.',
        },
      },
    })

    expect(wrapper.text()).toContain('Super Metroid')
    expect(wrapper.text()).toContain('Exploration spatiale culte sur SNES.')
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).toContain('1 save')
    expect(wrapper.find('img').attributes('src')).toContain('thumbnails.libretro.com')

    await wrapper.find('button[aria-label="Retirer des favoris"]').trigger('click')
    expect(wrapper.emitted('toggleFavorite')?.[0]).toEqual([firstGame.gameHash])

    await wrapper.find('button[aria-label="Modifier la fiche du jeu"]').trigger('click')
    expect(wrapper.emitted('edit')?.[0]?.[0]).toMatchObject({ gameHash: firstGame.gameHash })

    await wrapper.find('button[aria-label="Supprimer le jeu de l\'appareil"]').trigger('click')
    expect(wrapper.text()).toContain('Retirer ce jeu')
    const romAndSavesBtn = wrapper.findAll('button').find((b) => b.text().includes('ROM + saves'))
    await romAndSavesBtn?.trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([firstGame.gameHash, true, false])

    wrapper.unmount()
  })

  it('renders cloud-only history tile and emits requestRom on click and cloud removal on delete', async () => {
    const cloudGame = sampleGames[1]
    expect(cloudGame).toBeDefined()
    if (!cloudGame) return

    const wrapper = await mountSuspended(LibraryGameCard, {
      props: {
        game: cloudGame,
      },
    })

    expect(wrapper.text()).toContain('ROM à charger')
    expect(wrapper.text()).toContain('Charger la ROM')

    await wrapper.find('button.card-link').trigger('click')
    expect(wrapper.emitted('requestRom')?.[0]?.[0]).toMatchObject({ gameHash: cloudGame.gameHash })

    await wrapper.find('button[aria-label="Retirer le jeu de l’historique cloud"]').trigger('click')
    const confirmCloudDelete = wrapper
      .findAll('button')
      .find((b) => b.text().includes("Retirer l'historique"))
    await confirmCloudDelete?.trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([cloudGame.gameHash, false, true])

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
