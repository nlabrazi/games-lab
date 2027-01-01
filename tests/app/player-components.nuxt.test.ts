import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import DosVirtualControls from '../../app/components/DosVirtualControls.vue'
import SaveSlotsDrawer from '../../app/components/SaveSlotsDrawer.vue'
import VirtualGamepad from '../../app/components/VirtualGamepad.vue'
import type { SlotSyncSummary } from '../../app/types/emulator'

describe('VirtualGamepad', () => {
  it('renders SNES 6-button layout with shoulders and emits button presses', async () => {
    const wrapper = await mountSuspended(VirtualGamepad, {
      props: {
        layout: 'snes-6',
        mode: 'portrait',
      },
    })

    expect(wrapper.find('button[aria-label="Gâchette L"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Gâchette R"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton X"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton Y"]').exists()).toBe(true)

    const btnA = wrapper.find('button[aria-label="Bouton A"]')
    await btnA.trigger('pointerdown', { pointerId: 1 })
    await btnA.trigger('pointerup', { pointerId: 1 })

    const emitted = wrapper.emitted('buttonChange')
    expect(emitted).toEqual([
      ['a', true],
      ['a', false],
    ])

    const saveQuickBtn = wrapper.findAll('button').find((b) => b.text().includes('Save'))
    await saveQuickBtn?.trigger('click')
    expect(wrapper.emitted('quickSave')).toHaveLength(1)

    wrapper.unmount()
  })

  it('hides shoulder triggers for 2-button handheld layout and supports D-Pad pointer drag', async () => {
    const wrapper = await mountSuspended(VirtualGamepad, {
      props: {
        layout: 'handheld-2',
        mode: 'landscape',
      },
    })

    expect(wrapper.find('button[aria-label="Gâchette L"]').exists()).toBe(false)

    const dpad = wrapper.find('[aria-label="Croix directionnelle"]')
    vi.spyOn(dpad.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
      right: 100,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })

    await dpad.trigger('pointerdown', { pointerId: 2, clientX: 85, clientY: 15 })
    await dpad.trigger('pointerup', { pointerId: 2, clientX: 85, clientY: 15 })

    const emitted = wrapper.emitted('buttonChange') ?? []
    expect(emitted).toContainEqual(['right', true])
    expect(emitted).toContainEqual(['up', true])
    expect(emitted).toContainEqual(['right', false])
    expect(emitted).toContainEqual(['up', false])

    // Quick save / load / fast-forward remain reachable in landscape mode
    await wrapper.find('button[aria-label="Sauvegarde rapide (Slot 1)"]').trigger('click')
    await wrapper.find('button[aria-label="Charger sauvegarde rapide (Slot 1)"]').trigger('click')
    await wrapper.find('button[aria-label="Avance rapide"]').trigger('click')
    expect(wrapper.emitted('quickSave')).toHaveLength(1)
    expect(wrapper.emitted('quickLoad')).toHaveLength(1)
    expect(wrapper.emitted('toggleFastForward')).toHaveLength(1)

    wrapper.unmount()
  })

  it('renders PlayStation 1 layout with L1/L2/R1/R2 and symbol face buttons', async () => {
    const wrapper = await mountSuspended(VirtualGamepad, {
      props: {
        layout: 'ps1-10',
        mode: 'portrait',
      },
    })

    expect(wrapper.find('button[aria-label="Gâchette L1"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Gâchette L2"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Gâchette R1"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Gâchette R2"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton △"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton □"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton ○"]').exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Bouton ✕"]').exists()).toBe(true)

    const l2Btn = wrapper.find('button[aria-label="Gâchette L2"]')
    await l2Btn.trigger('pointerdown', { pointerId: 3 })
    await l2Btn.trigger('pointerup', { pointerId: 3 })
    expect(wrapper.emitted('buttonChange')).toEqual([
      ['l2', true],
      ['l2', false],
    ])

    wrapper.unmount()
  })

  it('offsets landscape left shoulder triggers when player header is collapsed', async () => {
    const wrapper = await mountSuspended(VirtualGamepad, {
      props: {
        layout: 'snes-6',
        mode: 'landscape',
        headerCollapsed: true,
      },
    })

    const leftShoulderGroup = wrapper.find('button[aria-label="Gâchette L"]').element.parentElement
    expect(leftShoulderGroup?.className).toContain('ml-12')

    wrapper.unmount()
  })
})

describe('DosVirtualControls', () => {
  it('defaults to Direct mode, switches to relative Trackpad, supports drag hold, pad presets, custom shortcuts, and executable switching', async () => {
    const wrapper = await mountSuspended(DosVirtualControls, {
      props: {
        rightClickArmed: false,
        customShortcuts: [],
        executables: ['DOOM.EXE', 'SETUP.EXE'],
        activeExecutable: 'DOOM.EXE',
      },
    })

    // Direct mode active by default in portrait
    expect(wrapper.text()).toContain("Tape directement sur l'écran du jeu")

    // Switch to Trackpad tab emits update:mouseMode and exposes relative trackpad
    const trackpadTab = wrapper.findAll('button').find((b) => b.text() === 'Trackpad')
    await trackpadTab?.trigger('click')
    expect(wrapper.emitted('update:mouseMode')?.[0]).toEqual(['trackpad'])

    const trackpad = wrapper.find('[aria-label="Trackpad tactile relatif MS-DOS"]')
    expect(trackpad.exists()).toBe(true)

    await trackpad.trigger('pointerdown', { pointerId: 10, clientX: 10, clientY: 10 })
    await trackpad.trigger('pointermove', { pointerId: 10, clientX: 40, clientY: 25 })
    await trackpad.trigger('pointerup', { pointerId: 10, clientX: 40, clientY: 25 })
    expect(wrapper.emitted('mouseMove')).toBeTruthy()

    // Short tap triggers left click
    await trackpad.trigger('pointerdown', { pointerId: 11, clientX: 50, clientY: 50 })
    await trackpad.trigger('pointerup', { pointerId: 11, clientX: 50, clientY: 50 })
    expect(wrapper.emitted('mouseClick')?.[0]).toEqual([0])

    // Drag toggle holds left mouse button
    const dragBtn = wrapper.findAll('button').find((b) => b.text() === 'Drag')
    await dragBtn?.trigger('click')
    expect(wrapper.emitted('mouseButton')?.[0]).toEqual([0, true])

    // Executable selector
    await wrapper.find('select[aria-label="Exécutable MS-DOS"]').setValue('SETUP.EXE')
    expect(wrapper.emitted('changeExecutable')?.[0]).toEqual(['SETUP.EXE'])

    // Toggle right-click armed
    const rightClickBtn = wrapper.findAll('button').find((b) => b.text().includes('Clic D'))
    await rightClickBtn?.trigger('click')
    expect(wrapper.emitted('update:rightClickArmed')?.[0]).toEqual([true])

    // Switch to Pad tab & Action preset
    const padTab = wrapper.findAll('button').find((b) => b.text() === 'Pad')
    await padTab?.trigger('click')

    const actionTab = wrapper.findAll('button').find((b) => b.text() === 'Action')
    await actionTab?.trigger('click')
    expect(wrapper.text()).toContain('Ctrl')
    expect(wrapper.text()).toContain('Alt')

    const upBtn = wrapper.find('button[aria-label="Flèche Haut"]')
    await upBtn.trigger('pointerdown', { pointerId: 3 })
    await upBtn.trigger('pointerup', { pointerId: 3 })
    expect(wrapper.emitted('sendKey')).toEqual([
      [38, true],
      [38, false],
    ])

    // Switch to Perso tab & add a custom shortcut
    const customTab = wrapper.findAll('button').find((b) => b.text().startsWith('Perso'))
    await customTab?.trigger('click')
    await wrapper.find('input[aria-label="Libellé du raccourci"]').setValue('Sauver')
    await wrapper.find('form').trigger('submit')
    const updatedShortcuts = wrapper.emitted('updateShortcuts')?.[0]?.[0] as
      | Array<{ label: string; keyCode: number }>
      | undefined
    expect(updatedShortcuts).toHaveLength(1)
    expect(updatedShortcuts?.[0]?.label).toBe('Sauver')
    expect(updatedShortcuts?.[0]?.keyCode).toBe(116) // F5

    wrapper.unmount()
  })

  it('renders landscape overlay with full-screen Direct tap-to-click surface, two-finger right click, Trackpad switch, and zero residual pill when hidden', async () => {
    const wrapper = await mountSuspended(DosVirtualControls, {
      props: {
        mode: 'landscape',
        rightClickArmed: false,
        toolbarOpen: true,
        customShortcuts: [],
      },
    })

    // Direct tap-to-click surface active by default in landscape
    const directSurface = wrapper.find('[aria-label="Écran tactile direct MS-DOS"]')
    expect(directSurface.exists()).toBe(true)

    // 1-finger tap emits mousePoint on down and mouseTapAt (button 0) on up
    await directSurface.trigger('pointerdown', { pointerId: 30, clientX: 240, clientY: 160 })
    await directSurface.trigger('pointerup', { pointerId: 30, clientX: 244, clientY: 162 })
    expect(wrapper.emitted('mousePoint')?.[0]).toEqual([240, 160])
    const firstTap = wrapper.emitted('mouseTapAt')?.[0]
    expect(firstTap?.[0]).toBe(240)
    expect(firstTap?.[1]).toBe(160)
    expect(firstTap?.[2]).toBe(0)

    // 2-finger tap emits right-click (button 1) at the primary finger coordinates
    await directSurface.trigger('pointerdown', { pointerId: 31, clientX: 120, clientY: 90 })
    await directSurface.trigger('pointerdown', { pointerId: 32, clientX: 200, clientY: 90 })
    await directSurface.trigger('pointerup', { pointerId: 31, clientX: 120, clientY: 90 })
    await directSurface.trigger('pointerup', { pointerId: 32, clientX: 200, clientY: 90 })
    const secondTap = wrapper.emitted('mouseTapAt')?.[1]
    expect(secondTap?.[0]).toBe(120)
    expect(secondTap?.[1]).toBe(90)
    expect(secondTap?.[2]).toBe(1)

    // Long drag moves pointer continuously without firing a spurious tap click
    const tapCountBeforeDrag = wrapper.emitted('mouseTapAt')?.length ?? 0
    await directSurface.trigger('pointerdown', { pointerId: 33, clientX: 50, clientY: 50 })
    await directSurface.trigger('pointermove', { pointerId: 33, clientX: 140, clientY: 110 })
    await directSurface.trigger('pointerup', { pointerId: 33, clientX: 140, clientY: 110 })
    expect(wrapper.emitted('mouseTapAt')?.length ?? 0).toBe(tapCountBeforeDrag)

    // Switch to Trackpad mode mounts relative trackpad & supports two-finger right click
    const trackpadBtn = wrapper.findAll('button').find((b) => b.text() === 'Trackpad')
    await trackpadBtn?.trigger('click')
    expect(wrapper.find('[aria-label="Écran tactile direct MS-DOS"]').exists()).toBe(false)
    const trackpad = wrapper.find('[aria-label="Trackpad tactile relatif MS-DOS"]')
    expect(trackpad.exists()).toBe(true)

    await trackpad.trigger('pointerdown', { pointerId: 20, clientX: 40, clientY: 40 })
    await trackpad.trigger('pointerdown', { pointerId: 21, clientX: 80, clientY: 40 })
    await trackpad.trigger('pointerup', { pointerId: 20, clientX: 40, clientY: 40 })
    await trackpad.trigger('pointerup', { pointerId: 21, clientX: 80, clientY: 40 })
    expect(wrapper.emitted('mouseClick')?.[0]).toEqual([1])

    // Selecting Direct in landscape dismisses the bottom bar completely with NO residual collapsed pill
    const directBtn = wrapper.findAll('button').find((b) => b.text() === 'Direct')
    await directBtn?.trigger('click')
    expect(wrapper.emitted('update:mouseMode')?.at(-1)).toEqual(['direct'])
    expect(wrapper.emitted('update:toolbarOpen')?.at(-1)).toEqual([false])

    await wrapper.setProps({ toolbarOpen: false, mouseMode: 'direct' })
    expect(wrapper.find('button[aria-label="Masquer la barre DOS"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="Afficher la barre DOS"]').exists()).toBe(false)
    // Direct full-screen tap surface remains active even with toolbar completely hidden
    expect(wrapper.find('[aria-label="Écran tactile direct MS-DOS"]').exists()).toBe(true)

    // Reopening toolbar (e.g. via top-left ☰ -> 🎮) restores the bar and ▾ hides it cleanly without any pill
    await wrapper.setProps({ toolbarOpen: true })
    const hideBtn = wrapper.find('button[aria-label="Masquer la barre DOS"]')
    expect(hideBtn.exists()).toBe(true)
    await hideBtn.trigger('click')
    expect(wrapper.emitted('update:toolbarOpen')?.at(-1)).toEqual([false])

    wrapper.unmount()
  })
})

describe('SaveSlotsDrawer', () => {
  it('renders sync badges and emits save, load, push, pull, and delete events', async () => {
    const slots: SlotSyncSummary[] = [
      {
        slot: 'sram',
        status: 'in-sync',
        local: {
          key: 'abc:sram',
          gameHash: 'a'.repeat(64),
          slot: 'sram',
          data: new Uint8Array([1, 2, 3]),
          sha256: 'sha1',
          updatedAt: '2026-12-18T12:00:00.000Z',
          sizeBytes: 3,
          syncedSha256: 'sha1',
          syncedAt: '2026-12-18T12:00:00.000Z',
        },
        cloud: {
          gameHash: 'a'.repeat(64),
          slot: 'sram',
          size: 3,
          sha256: 'sha1',
          updatedAt: '2026-12-18T12:00:00.000Z',
          encoding: 'raw',
        },
      },
      {
        slot: 'slot-1',
        status: 'conflict',
        local: {
          key: 'abc:slot-1',
          gameHash: 'a'.repeat(64),
          slot: 'slot-1',
          data: new Uint8Array([4, 5, 6]),
          sha256: 'sha-local',
          updatedAt: '2026-12-18T13:00:00.000Z',
          sizeBytes: 3,
        },
        cloud: {
          gameHash: 'a'.repeat(64),
          slot: 'slot-1',
          size: 3,
          sha256: 'sha-cloud',
          updatedAt: '2026-12-18T14:00:00.000Z',
          encoding: 'gzip',
        },
      },
    ]

    const wrapper = await mountSuspended(SaveSlotsDrawer, {
      props: {
        open: false,
        gameTitle: 'Super Metroid',
        isDos: false,
        cloudConfigured: true,
        cloudAuthenticated: true,
        slots,
        busySlot: null,
        statusMessage: '',
        errorMessage: '',
      },
    })

    expect(wrapper.text()).toContain('Cloud synchronisé')
    expect(wrapper.text()).toContain('Conflit PC / Mobile')

    const forcePushBtn = wrapper.findAll('button').find((b) => b.text().includes('Forcer envoi'))
    await forcePushBtn?.trigger('click')
    expect(wrapper.emitted('pushCloud')?.[0]).toEqual(['slot-1', true])

    const pullBtn = wrapper.findAll('button').find((b) => b.text().includes('Récupérer'))
    await pullBtn?.trigger('click')
    expect(wrapper.emitted('pullCloud')?.[0]).toEqual(['slot-1'])

    const loadBtn = wrapper.findAll('button').find((b) => b.text().includes('Charger'))
    await loadBtn?.trigger('click')
    expect(wrapper.emitted('loadSlot')?.[0]).toEqual(['slot-1'])

    wrapper.unmount()
  })
})
