import 'fake-indexeddb/auto'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { strToU8, zipSync } from 'fflate'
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

describe('Home Hub (pages/index.vue) — Poster Gallery, Active Filters & Cloud History', () => {
  beforeEach(async () => {
    await clearDb()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await clearDb()
  })

  it('imports local ROMs, filters by active consoles, edits via card menu, searches, and deletes', async () => {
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
      expect(wrapper.text()).toContain('Charge tes propres jeux')
    })

    // Import valid ROM + unsupported text file
    const input = wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]')
      .element as HTMLInputElement
    const snesRom = new File([new Uint8Array([1, 2, 3, 4])], 'Chrono_Trigger_(USA).sfc')
    const badFile = new File([new Uint8Array([9, 9])], 'notes.txt')
    Object.defineProperty(input, 'files', { value: [snesRom, badFile], configurable: true })
    await wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]').trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger')
      expect(wrapper.text()).toContain('notes.txt')
      expect(wrapper.find('#console-tab-snes').exists()).toBe(true)
    })

    // Open contextual menu & toggle favorite
    await wrapper.find('button[aria-label="Options pour Chrono Trigger"]').trigger('click')
    const favItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Ajouter aux favoris'))
    await favItem?.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Favoris (1)')
    })

    // Stub dialog methods for EditGameDialog
    const dialogs = wrapper.findAll('dialog')
    for (const d of dialogs) {
      const el = d.element as HTMLDialogElement
      el.showModal = vi.fn(() => el.setAttribute('open', ''))
      el.close = vi.fn(() => {
        el.removeAttribute('open')
        el.dispatchEvent(new Event('close'))
      })
    }

    // Edit title via contextual menu -> EditGameDialog
    await wrapper.find('button[aria-label="Options pour Chrono Trigger"]').trigger('click')
    const editItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Fiche & jaquette'))
    await editItem?.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('dialog.edit-game-dialog input[type="text"]').exists()).toBe(true)
    })
    await wrapper.find('dialog.edit-game-dialog input[type="text"]').setValue('Chrono Trigger FR')
    await wrapper.find('dialog.edit-game-dialog textarea').setValue('RPG temporel culte')
    await wrapper.find('dialog.edit-game-dialog form').trigger('submit')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger FR')
    })

    // Search miss & match
    const searchInput = wrapper.find('#hub-search-desktop')
    await searchInput.setValue('Inexistant')
    expect(wrapper.text()).toContain('Aucun jeu ne correspond')
    await searchInput.setValue('')
    expect(wrapper.text()).toContain('Chrono Trigger FR')

    // Delete game via contextual menu
    await wrapper.find('button[aria-label="Options pour Chrono Trigger FR"]').trigger('click')
    const deleteItem = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('Supprimer'))
    await deleteItem?.trigger('click')
    const confirmBtn = wrapper
      .findAll('[role="menuitem"]')
      .find((b) => b.text().includes('ROM seule'))
    await confirmBtn?.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Charge tes propres jeux')
    })

    wrapper.unmount()
  })

  it('prompts system selection when importing an ambiguous Arcade ZIP archive', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ configured: false, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const wrapper = await mountSuspended(IndexPage)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Charge tes propres jeux')
    })

    const arcadeZipBytes = zipSync({
      '201-p1.p1': strToU8('ROM-DATA'),
      '201-s1.s1': strToU8('SPRITE-DATA'),
    })
    const zipCopy = new Uint8Array(arcadeZipBytes.byteLength)
    zipCopy.set(arcadeZipBytes)
    const arcadeZip = new File([zipCopy], 'mslug.zip', { type: 'application/zip' })

    const input = wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]')
      .element as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [arcadeZip], configurable: true })
    await wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]').trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('mslug.zip')
      expect(wrapper.text()).toContain('pour quel système')
    })

    const arcadeBtn = wrapper.findAll('button').find((b) => b.text().includes('Arcade / Neo Geo'))
    await arcadeBtn?.trigger('click')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('mslug')
      expect(wrapper.find('#console-tab-arcade').exists()).toBe(true)
    })

    wrapper.unmount()
  })

  it('links a different local ROM revision seamlessly to an existing cloud entry via relink or suggestion banner', async () => {
    const cloudHash = 'c'.repeat(64)
    const pushedPayloads: Array<{ games: Array<{ gameHash: string; linkedHashes?: string[] }> }> =
      []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/session')) {
        return new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/library') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}'))
        pushedPayloads.push(body)
        return new Response(JSON.stringify({ games: body.games ?? [] }), {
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

    // 1. Import via standard picker with a different ROM revision -> offers 1-click link suggestion
    const fileInput = wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]')
    const euRom = new File([new Uint8Array([7, 8, 9, 10])], 'Donkey_Kong_Country_(EU).sfc')
    Object.defineProperty(fileInput.element, 'files', { value: [euRom], configurable: true })
    await fileInput.trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('correspond-il à ta fiche cloud')
      expect(wrapper.text()).toContain('Lier les sauvegardes')
    })

    const linkBtn = wrapper.findAll('button').find((b) => b.text().includes('Lier les sauvegardes'))
    await linkBtn?.trigger('click')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('lié à tes sauvegardes cloud existantes')
      expect(
        pushedPayloads.some((p) =>
          p.games.some((g) => g.gameHash === cloudHash && (g.linkedHashes?.length ?? 0) === 1),
        ),
      ).toBe(true)
    })

    wrapper.unmount()
  })

  it('restores validated cover and title immediately on exact ROM re-import without re-querying /api/game-info', async () => {
    const { computeRomFingerprint } = await import('../../app/utils/game-hash')
    const romBytes = new Uint8Array([42, 43, 44, 45, 46, 47])
    const romFile = new File([romBytes], 'ct_raw_dump_v1.sfc')
    const exactHash = await computeRomFingerprint(new Blob([romBytes]))

    const gameInfoCalls: string[] = []
    const pushedTitles: string[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/auth/session')) {
        return new Response(JSON.stringify({ configured: true, authenticated: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/game-info')) {
        gameInfoCalls.push(url)
        return new Response(JSON.stringify({ found: false, description: '' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/library') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body ?? '{}')) as {
          games?: Array<{ title: string }>
        }
        for (const g of body.games ?? []) pushedTitles.push(g.title)
        return new Response(JSON.stringify({ games: body.games ?? [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/api/library')) {
        return new Response(
          JSON.stringify({
            games: [
              {
                gameHash: exactHash,
                title: 'Chrono Trigger HD',
                systemId: 'snes',
                fileName: 'ct_raw_dump_v1.sfc',
                sizeBytes: romBytes.byteLength,
                description: 'Fiche déjà validée sur serveur.',
                coverUrl: `/api/covers/${'a'.repeat(32)}.jpg`,
                releaseYear: 1995,
                genres: ['RPG'],
                metadataValidated: true,
                favorite: true,
                addedAt: '2026-12-18T10:00:00.000Z',
                lastPlayedAt: '2026-12-19T08:00:00.000Z',
                playTimeSeconds: 420,
                updatedAt: '2026-12-19T08:00:00.000Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ found: false, entry: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const wrapper = await mountSuspended(IndexPage)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger HD')
    })

    const fileInput = wrapper.find('input[aria-label="Sélectionner des fichiers de jeux"]')
    Object.defineProperty(fileInput.element, 'files', { value: [romFile], configurable: true })
    await fileInput.trigger('change')

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Chrono Trigger HD')
      expect(pushedTitles).toContain('Chrono Trigger HD')
    })

    expect(pushedTitles).not.toContain('ct raw dump v1')
    expect(gameInfoCalls).toHaveLength(0)

    wrapper.unmount()
  })
})
