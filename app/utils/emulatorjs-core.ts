const EMULATORJS_VERSION = '4.2.3'
const JSDELIVR_NPM_BASE = 'https://cdn.jsdelivr.net/npm'
const EXTRACT_7Z_WORKER_URL = `${JSDELIVR_NPM_BASE}/@emulatorjs/emulatorjs@${EMULATORJS_VERSION}/data/compression/extract7z.js`
const WORKER_TIMEOUT_MS = 45_000

export interface ExtractedCoreAssets {
  jsBlob: Blob
  wasmBlob: Blob
}

export interface LoadEmulatorJsCoreOptions {
  onStatus?: (message: string) => void
  fetchImpl?: typeof fetch
  workerFactory?: (scriptUrl: string) => Worker
}

interface WorkerMessagePayload {
  t?: number
  file?: string
  data?: Uint8Array | ArrayBuffer
  current?: number
  total?: number
}

const coreAssetsCache = new Map<string, Promise<ExtractedCoreAssets>>()
let extract7zScriptPromise: Promise<string> | null = null

export const clearEmulatorJsCoreCache = () => {
  coreAssetsCache.clear()
  extract7zScriptPromise = null
}

export const buildEmulatorJsCoreDataUrl = (coreName: string): string =>
  `${JSDELIVR_NPM_BASE}/@emulatorjs/core-${encodeURIComponent(coreName)}@${EMULATORJS_VERSION}/${encodeURIComponent(coreName)}-wasm.data`

export const adaptEmulatorJsCoreScript = (rawJs: string, coreName: string): string => {
  if (!rawJs.includes('var EJS_Runtime')) {
    throw new Error(`Le script du cœur ${coreName} n'est pas au format EmulatorJS attendu.`)
  }
  if (!rawJs.includes('readyPromiseResolve(Module)')) {
    throw new Error(`Point d'initialisation Emscripten introuvable pour le cœur ${coreName}.`)
  }

  const adapted = rawJs
    .replace(/\bvar\s+setImmediate\s*;/, '')
    .replace(
      'navigator.wakeLock.request("screen")',
      'navigator.wakeLock.request("screen").catch(()=>null)',
    )
    .replace('readyPromiseResolve(Module)', () =>
      [
        "Module.asm = Module.asm || (typeof wasmExports !== 'undefined' ? wasmExports : true);",
        'readyPromiseResolve({',
        "  AL: typeof AL === 'undefined' ? null : AL,",
        "  Browser: typeof Browser === 'undefined' ? null : Browser,",
        '  JSEvents,',
        '  Module,',
        '  exit: _emscripten_force_exit,',
        '})',
      ].join('\n'),
    )

  return [
    '/* games-lab EmulatorJS -> Nostalgist core adapter */',
    adapted,
    'export async function getEmscripten({ Module }) {',
    '  if (!Module.parent && Module.canvas) {',
    '    Module.parent = Module.canvas.parentElement || Module.canvas;',
    '  }',
    '  Module.callbacks = {',
    '    ...(Module.callbacks || {}),',
    '    setupCoreSettingFile(filePath) {',
    '      try {',
    "        const src = '/home/web_user/retroarch/userdata/retroarch-core-options.cfg';",
    "        const content = Module.FS.readFile(src, { encoding: 'utf8' });",
    "        const dir = filePath.slice(0, filePath.lastIndexOf('/'));",
    '        if (dir) Module.FS.mkdirTree(dir);',
    '        Module.FS.writeFile(filePath, content);',
    '      } catch {}',
    '    },',
    '  };',
    '  const result = await EJS_Runtime(Module);',
    '  const resolvedModule = result?.Module ?? result;',
    "  if (resolvedModule && typeof resolvedModule.callMain === 'function') {",
    '    const origCallMain = resolvedModule.callMain.bind(resolvedModule);',
    '    resolvedModule.callMain = (...args) => {',
    '      const ret = origCallMain(...args);',
    "      if (typeof resolvedModule.resumeMainLoop === 'function') {",
    '        resolvedModule.resumeMainLoop();',
    '      }',
    "      if (typeof resolvedModule._ejs_set_keyboard_enabled === 'function') {",
    '        resolvedModule._ejs_set_keyboard_enabled(1);',
    '      }',
    '      return ret;',
    '    };',
    '  }',
    '  return result;',
    '}',
  ].join('\n')
}

const fetchExtract7zWorkerScript = (fetchImpl: typeof fetch): Promise<string> => {
  if (!extract7zScriptPromise) {
    extract7zScriptPromise = fetchImpl(EXTRACT_7Z_WORKER_URL)
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Impossible de charger le décompresseur 7z (HTTP ${response.status}).`)
        }
        return await response.text()
      })
      .catch((error) => {
        extract7zScriptPromise = null
        throw error
      })
  }
  return extract7zScriptPromise
}

const extract7zArchive = (
  archiveBytes: Uint8Array,
  workerScriptText: string,
  options: {
    onProgress?: (percent: number) => void
    workerFactory?: (scriptUrl: string) => Worker
  } = {},
): Promise<Record<string, Uint8Array>> =>
  new Promise((resolve, reject) => {
    const workerBlob = new Blob([workerScriptText], { type: 'application/javascript' })
    const workerUrl = URL.createObjectURL(workerBlob)
    const worker = options.workerFactory ? options.workerFactory(workerUrl) : new Worker(workerUrl)
    const files: Record<string, Uint8Array> = {}
    let settled = false

    const cleanup = () => {
      clearTimeout(timer)
      try {
        worker.terminate()
      } catch {
        // Ignore terminate errors
      }
      URL.revokeObjectURL(workerUrl)
    }

    const finishResolve = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(files)
    }

    const finishReject = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    const timer = setTimeout(() => {
      finishReject(new Error('Délai dépassé lors de la décompression du cœur émulateur.'))
    }, WORKER_TIMEOUT_MS)

    worker.onmessage = (event: MessageEvent<WorkerMessagePayload>) => {
      const payload = event.data
      if (!payload) return

      if (
        payload.t === 4 &&
        typeof payload.current === 'number' &&
        typeof payload.total === 'number' &&
        payload.total > 0
      ) {
        const percent = Math.min(
          100,
          Math.max(0, Math.round((payload.current / payload.total) * 100)),
        )
        options.onProgress?.(percent)
        return
      }

      if (payload.t === 2 && typeof payload.file === 'string' && payload.data) {
        const bytes =
          payload.data instanceof Uint8Array ? payload.data : new Uint8Array(payload.data)
        const baseName = payload.file.split('/').pop() ?? payload.file
        files[baseName] = bytes
        return
      }

      if (payload.t === 1) {
        finishResolve()
      }
    }

    worker.onerror = (event) => {
      finishReject(new Error(event.message || 'Erreur du worker de décompression 7z.'))
    }

    worker.onmessageerror = () => {
      finishReject(new Error('Message invalide reçu du worker de décompression 7z.'))
    }

    worker.postMessage(archiveBytes)
  })

export const loadEmulatorJsCore = async (
  coreName: string,
  options: LoadEmulatorJsCoreOptions = {},
): Promise<ExtractedCoreAssets> => {
  const cached = coreAssetsCache.get(coreName)
  if (cached) return cached

  const fetchImpl = options.fetchImpl ?? fetch

  const loadPromise = (async (): Promise<ExtractedCoreAssets> => {
    options.onStatus?.(`Téléchargement du cœur ${coreName}…`)
    const [workerScript, archiveResponse] = await Promise.all([
      fetchExtract7zWorkerScript(fetchImpl),
      fetchImpl(buildEmulatorJsCoreDataUrl(coreName)),
    ])

    if (!archiveResponse.ok) {
      throw new Error(
        `Impossible de télécharger le cœur ${coreName} (HTTP ${archiveResponse.status}).`,
      )
    }

    const archiveBytes = new Uint8Array(await archiveResponse.arrayBuffer())
    options.onStatus?.(`Décompression du cœur ${coreName}…`)

    const extracted = await extract7zArchive(archiveBytes, workerScript, {
      onProgress: (percent) => {
        options.onStatus?.(`Décompression du cœur ${coreName} (${percent} %)…`)
      },
      workerFactory: options.workerFactory,
    })

    const jsKey = `${coreName}_libretro.js`
    const wasmKey = `${coreName}_libretro.wasm`
    const jsBytes = extracted[jsKey]
    const wasmBytes = extracted[wasmKey]

    if (!jsBytes || !wasmBytes) {
      throw new Error(`Archive du cœur ${coreName} incomplète (${jsKey} / ${wasmKey} manquants).`)
    }

    const rawJs = new TextDecoder().decode(jsBytes)
    const adaptedJs = adaptEmulatorJsCoreScript(rawJs, coreName)
    const wasmCopy = new Uint8Array(wasmBytes.byteLength)
    wasmCopy.set(wasmBytes)

    return {
      jsBlob: new Blob([adaptedJs], { type: 'application/javascript' }),
      wasmBlob: new Blob([wasmCopy], { type: 'application/wasm' }),
    }
  })().catch((error) => {
    coreAssetsCache.delete(coreName)
    throw error
  })

  coreAssetsCache.set(coreName, loadPromise)
  return loadPromise
}
