import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  adaptEmulatorJsCoreScript,
  buildEmulatorJsCoreDataUrl,
  clearEmulatorJsCoreCache,
  loadEmulatorJsCore,
} from '../../app/utils/emulatorjs-core'

const SAMPLE_EJS_CORE_JS = [
  'var setImmediate;',
  'var EJS_Runtime = (() => {',
  '  return async function(moduleArg = {}) {',
  '    var Module = moduleArg;',
  '    var readyPromiseResolve;',
  '    var readyPromise = new Promise((resolve) => { readyPromiseResolve = resolve; });',
  '    readyPromiseResolve(Module);',
  '    return readyPromise;',
  '  };',
  '})();',
].join('\n')

describe('emulatorjs-core adapter & loader', () => {
  afterEach(() => {
    clearEmulatorJsCoreCache()
    vi.restoreAllMocks()
  })

  it('builds pinned jsDelivr URLs for EmulatorJS WASM core data', () => {
    expect(buildEmulatorJsCoreDataUrl('puae')).toBe(
      'https://cdn.jsdelivr.net/npm/@emulatorjs/core-puae@4.2.3/puae-wasm.data',
    )
  })

  it('adapts EmulatorJS core scripts to valid Nostalgist ESM getEmscripten contract', () => {
    const adapted = adaptEmulatorJsCoreScript(SAMPLE_EJS_CORE_JS, 'puae')

    expect(adapted).not.toMatch(/\bvar\s+setImmediate\s*;/)
    expect(adapted).not.toContain('import.meta.url')
    expect(adapted).not.toMatch(/^var Module/)
    expect(adapted).toContain('Module.asm = Module.asm ||')
    expect(adapted).toContain('export async function getEmscripten({ Module })')
    expect(adapted).toContain('await EJS_Runtime(Module)')
    expect(adapted).toContain('resumeMainLoop()')

    // Ensure the adapted body is syntactically valid JavaScript (catches broken replacements)
    const bodyWithoutExport = adapted.replace('export async function', 'async function')
    expect(() => new Function(bodyWithoutExport)).not.toThrow()
  })

  it('rejects incompatible core scripts clearly', () => {
    expect(() => adaptEmulatorJsCoreScript('console.log(1)', 'puae')).toThrow(/EmulatorJS/)
    expect(() => adaptEmulatorJsCoreScript('var EJS_Runtime = () => {};', 'puae')).toThrow(
      /Emscripten/,
    )
  })

  it('downloads, extracts via worker, caches, and cleans up object URLs', async () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-7z-worker')
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('extract7z.js')) {
        return new Response('/* worker script */', { status: 200 })
      }
      if (url.endsWith('puae-wasm.data')) {
        return new Response(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf]), { status: 200 })
      }
      return new Response(null, { status: 404 })
    }) as unknown as typeof fetch

    const terminateMock = vi.fn()
    const workerFactory = vi.fn((_url: string) => {
      const fakeWorker = {
        onmessage: null as ((event: MessageEvent) => void) | null,
        onerror: null as ((event: ErrorEvent) => void) | null,
        onmessageerror: null as ((event: MessageEvent) => void) | null,
        terminate: terminateMock,
        postMessage: () => {
          queueMicrotask(() => {
            fakeWorker.onmessage?.({ data: { t: 4, current: 50, total: 100 } } as MessageEvent)
            fakeWorker.onmessage?.({
              data: {
                t: 2,
                file: 'puae_libretro.js',
                data: new TextEncoder().encode(SAMPLE_EJS_CORE_JS),
              },
            } as MessageEvent)
            fakeWorker.onmessage?.({
              data: {
                t: 2,
                file: 'puae_libretro.wasm',
                data: new Uint8Array([0x00, 0x61, 0x73, 0x6d]),
              },
            } as MessageEvent)
            fakeWorker.onmessage?.({ data: { t: 1 } } as MessageEvent)
          })
        },
      }
      return fakeWorker as unknown as Worker
    })

    const statuses: string[] = []
    const assets = await loadEmulatorJsCore('puae', {
      onStatus: (msg) => statuses.push(msg),
      fetchImpl: fetchMock,
      workerFactory,
    })

    expect(createUrlSpy).toHaveBeenCalledTimes(1)
    expect(terminateMock).toHaveBeenCalledTimes(1)
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-7z-worker')
    expect(statuses.some((s) => s.includes('50 %'))).toBe(true)

    const jsText = await assets.jsBlob.text()
    expect(jsText).toContain('export async function getEmscripten')
    expect(new Uint8Array(await assets.wasmBlob.arrayBuffer())).toEqual(
      new Uint8Array([0x00, 0x61, 0x73, 0x6d]),
    )

    // Subsequent call returns cached assets without re-fetching
    const cached = await loadEmulatorJsCore('puae', { fetchImpl: fetchMock, workerFactory })
    expect(cached).toBe(assets)
    expect(workerFactory).toHaveBeenCalledTimes(1)
  })

  it('evicts failed loads from cache so subsequent retries can succeed', async () => {
    const failingFetch = vi.fn(
      async () => new Response(null, { status: 503 }),
    ) as unknown as typeof fetch

    await expect(loadEmulatorJsCore('puae', { fetchImpl: failingFetch })).rejects.toThrow(/503/)

    expect(failingFetch).toHaveBeenCalledTimes(2)
  })
})
