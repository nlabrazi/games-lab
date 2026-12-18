import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudSyncDialog from '../../app/components/CloudSyncDialog.vue'
import DropImportZone from '../../app/components/DropImportZone.vue'
import LibraryGameCard from '../../app/components/LibraryGameCard.vue'
import StorageMeter from '../../app/components/StorageMeter.vue'
import SystemFilterBar from '../../app/components/SystemFilterBar.vue'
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
    storageBackend: 'idb',
    playTimeSeconds: 0,
  },
]

describe('DropImportZone', () => {
  it('renders supported systems and emits selected files with optional forced system', async () => {
    const wrapper = await mountSuspended(DropImportZone)
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).toContain('GBA')
    expect(wrapper.text()).toContain('DOS')

    await wrapper.find('select').setValue('gba')
    const input = wrapper.find('input[type="file"]').element as HTMLInputElement
    const file = new File([new Uint8Array([1, 2, 3])], 'mystery.bin')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await wrapper.find('input[type="file"]').trigger('change')

    const emitted = wrapper.emitted('importFiles')
    expect(emitted).toBeTruthy()
    expect(emitted?.[0]?.[0]).toHaveLength(1)
    expect(emitted?.[0]?.[1]).toBe('gba')

    wrapper.unmount()
  })
})

describe('SystemFilterBar', () => {
  it('displays system counts, switches filters, and updates search query', async () => {
    const wrapper = await mountSuspended(SystemFilterBar, {
      props: {
        games: sampleGames,
        filter: 'all',
        search: '',
      },
    })

    expect(wrapper.text()).toContain('Tous (2)')
    expect(wrapper.text()).toContain('Favoris (1)')
    expect(wrapper.text()).toContain('SNES')
    expect(wrapper.text()).toContain('GBA')

    const buttons = wrapper.findAll('button[role="tab"]')
    await buttons[2]?.trigger('click')
    expect(wrapper.emitted('update:filter')?.[0]).toEqual(['gba'])

    await wrapper.find('input[type="search"]').setValue('Metroid')
    expect(wrapper.emitted('update:search')?.[0]).toEqual(['Metroid'])

    wrapper.unmount()
  })
})

describe('LibraryGameCard', () => {
  it('supports favorite toggle, inline rename, and two-step delete confirmation', async () => {
    const firstGame = sampleGames[0]
    expect(firstGame).toBeDefined()
    if (!firstGame) return

    const wrapper = await mountSuspended(LibraryGameCard, {
      props: { game: firstGame },
    })

    expect(wrapper.text()).toContain('Super Metroid')
    expect(wrapper.text()).toContain('SNES')

    await wrapper.find('button[aria-label="Retirer des favoris"]').trigger('click')
    expect(wrapper.emitted('toggleFavorite')?.[0]).toEqual([sampleGames[0]?.gameHash])

    await wrapper.find('button[aria-label="Renommer le jeu"]').trigger('click')
    await wrapper.find('input[type="text"]').setValue('Super Metroid Zero')
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('rename')?.[0]).toEqual([sampleGames[0]?.gameHash, 'Super Metroid Zero'])

    await wrapper.find('button[aria-label="Supprimer le jeu de l\'appareil"]').trigger('click')
    expect(wrapper.text()).toContain('Retirer ce jeu')
    const romAndSavesBtn = wrapper.findAll('button').find((b) => b.text().includes('ROM + saves'))
    await romAndSavesBtn?.trigger('click')
    expect(wrapper.emitted('remove')?.[0]).toEqual([sampleGames[0]?.gameHash, true])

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

  it('handles unconfigured state and password login flow cleanly', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ configured: true, authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )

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
    })

    wrapper.unmount()
  })
})
