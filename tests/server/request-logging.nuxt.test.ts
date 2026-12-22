import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createError, createEvent, type H3Event } from 'h3'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  getErrorLogDescriptor,
  resolveErrorStatusCode,
  serializeError,
} from '../../server/utils/api-logger'

vi.hoisted(() => {
  vi.stubGlobal('defineNitroPlugin', <T>(plugin: T) => plugin)
})

const { default: requestLoggingPlugin } = await import('../../server/plugins/request-logging')

type HookHandler = (...args: unknown[]) => void

function createMockEvent(
  options: {
    method?: string
    url?: string
    statusCode?: number
    headers?: Record<string, string>
  } = {},
): H3Event {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = options.method ?? 'GET'
  req.url = options.url ?? '/'
  req.headers = { ...options.headers }
  const res = new ServerResponse(req)
  if (options.statusCode !== undefined) {
    res.statusCode = options.statusCode
  }
  return createEvent(req, res)
}

function registerPluginHooks() {
  const hooks = new Map<string, HookHandler>()
  const mockNitroApp = {
    hooks: {
      hook: (name: string, fn: HookHandler) => {
        hooks.set(name, fn)
      },
    },
  }
  requestLoggingPlugin(mockNitroApp as never)
  return hooks
}

describe('request-logging plugin & api-logger helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('resolves error status codes from H3/HTTP errors before response fallback', () => {
    expect(resolveErrorStatusCode(createError({ statusCode: 401 }), 200)).toBe(401)
    expect(resolveErrorStatusCode({ status: 404 }, 200)).toBe(404)
    expect(resolveErrorStatusCode(new Error('Not found'), 404)).toBe(404)
    expect(resolveErrorStatusCode(new Error('DB crash'), 503)).toBe(503)
    expect(resolveErrorStatusCode(new Error('Unexpected crash'), 200)).toBeUndefined()
    expect(resolveErrorStatusCode('raw error')).toBeUndefined()
  })

  it('classifies 4xx errors as warn and 5xx/unknown errors as error', () => {
    expect(getErrorLogDescriptor(400)).toEqual({ level: 'warn', message: 'HTTP client error' })
    expect(getErrorLogDescriptor(401)).toEqual({ level: 'warn', message: 'HTTP client error' })
    expect(getErrorLogDescriptor(404)).toEqual({ level: 'warn', message: 'HTTP client error' })
    expect(getErrorLogDescriptor(429)).toEqual({ level: 'warn', message: 'HTTP client error' })
    expect(getErrorLogDescriptor(500)).toEqual({
      level: 'error',
      message: 'Unhandled server error',
    })
    expect(getErrorLogDescriptor(503)).toEqual({
      level: 'error',
      message: 'Unhandled server error',
    })
    expect(getErrorLogDescriptor(undefined)).toEqual({
      level: 'error',
      message: 'Unhandled server error',
    })
  })

  it('serializes Error instances and primitive error values cleanly', () => {
    const err = new Error('Something broke')
    expect(serializeError(err)).toMatchObject({
      error: 'Error: Something broke',
      errorName: 'Error',
      errorMessage: 'Something broke',
    })
    expect(serializeError('plain failure')).toEqual({ error: 'plain failure' })
  })

  it('logs expected 4xx client errors (401/404) as warn in the Nitro error hook', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hooks = registerPluginHooks()
    const onError = hooks.get('error')
    expect(onError).toBeDefined()

    const unauthorizedEvent = createMockEvent({
      method: 'GET',
      url: '/api/library',
      statusCode: 200,
      headers: { 'x-request-id': 'req-401' },
    })
    onError?.(
      createError({
        statusCode: 401,
        statusMessage: 'Authentification requise pour acceder aux sauvegardes cloud',
      }),
      { event: unauthorizedEvent },
    )

    const notFoundEvent = createMockEvent({
      method: 'GET',
      url: '/.env',
      statusCode: 404,
    })
    onError?.(createError({ statusCode: 404, statusMessage: 'Page not found: /.env' }), {
      event: notFoundEvent,
    })

    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledTimes(2)

    const firstEntry = JSON.parse(String(warnSpy.mock.calls[0]?.[0]))
    expect(firstEntry).toMatchObject({
      app: 'games-lab',
      level: 'warn',
      route: '/api/library',
      method: 'GET',
      statusCode: 401,
      requestId: 'req-401',
      message: 'HTTP client error',
    })

    const secondEntry = JSON.parse(String(warnSpy.mock.calls[1]?.[0]))
    expect(secondEntry).toMatchObject({
      app: 'games-lab',
      level: 'warn',
      route: '/.env',
      method: 'GET',
      statusCode: 404,
      message: 'HTTP client error',
    })
  })

  it('logs 5xx and unhandled errors as error in the Nitro error hook', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hooks = registerPluginHooks()
    const onError = hooks.get('error')

    const serverErrorEvent = createMockEvent({
      method: 'POST',
      url: '/api/auth/login',
      statusCode: 503,
    })
    onError?.(createError({ statusCode: 503, statusMessage: 'Cloud sync not configured' }), {
      event: serverErrorEvent,
    })

    const crashEvent = createMockEvent({
      method: 'GET',
      url: '/api/saves',
      statusCode: 200,
    })
    onError?.(new Error('Disk read failed'), { event: crashEvent })

    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(2)

    const firstEntry = JSON.parse(String(errorSpy.mock.calls[0]?.[0]))
    expect(firstEntry).toMatchObject({
      level: 'error',
      route: '/api/auth/login',
      statusCode: 503,
      message: 'Unhandled server error',
    })

    const secondEntry = JSON.parse(String(errorSpy.mock.calls[1]?.[0]))
    expect(secondEntry).toMatchObject({
      level: 'error',
      route: '/api/saves',
      message: 'Unhandled server error',
      errorMessage: 'Disk read failed',
    })
    expect(secondEntry.statusCode).toBeUndefined()
  })

  it('logs completed requests in beforeResponse and skips benign static assets', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const hooks = registerPluginHooks()
    const onRequest = hooks.get('request')
    const onBeforeResponse = hooks.get('beforeResponse')

    const assetEvent = createMockEvent({ url: '/_nuxt/entry.js', statusCode: 200 })
    onRequest?.(assetEvent)
    onBeforeResponse?.(assetEvent)
    expect(logSpy).not.toHaveBeenCalled()

    const okEvent = createMockEvent({ url: '/api/health', statusCode: 200 })
    onRequest?.(okEvent)
    onBeforeResponse?.(okEvent)
    expect(logSpy).toHaveBeenCalledTimes(1)

    const clientErrEvent = createMockEvent({ url: '/api/library', statusCode: 401 })
    onRequest?.(clientErrEvent)
    onBeforeResponse?.(clientErrEvent)
    expect(warnSpy).toHaveBeenCalledTimes(1)

    const serverErrEvent = createMockEvent({ url: '/api/saves', statusCode: 500 })
    onRequest?.(serverErrEvent)
    onBeforeResponse?.(serverErrEvent)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })
})
