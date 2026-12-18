import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import loginHandler from '../../server/api/auth/login.post'
import logoutHandler from '../../server/api/auth/logout.post'
import sessionHandler from '../../server/api/auth/session.get'
import {
  clearLoginRateLimits,
  createSessionToken,
  isCloudSyncConfigured,
  isSyncAuthenticated,
  SYNC_COOKIE_NAME,
  verifySessionToken,
  verifySyncPassword,
} from '../../server/utils/sync-auth'

const createMockEvent = (
  options: {
    method?: string
    url?: string
    headers?: Record<string, string>
    body?: string | Buffer
  } = {},
) => {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = options.method ?? 'GET'
  req.url = options.url ?? '/'
  req.headers = { ...options.headers }
  if (options.body !== undefined) {
    const buf = typeof options.body === 'string' ? Buffer.from(options.body, 'utf8') : options.body
    req.headers['content-length'] = String(buf.byteLength)
    req.push(buf)
    req.push(null)
  }
  const res = new ServerResponse(req)
  return createEvent(req, res)
}

describe('sync-auth & /api/auth endpoints', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    clearLoginRateLimits()
    delete process.env.NUXT_SYNC_PASSWORD
    delete process.env.GAMES_LAB_SYNC_PASSWORD
    delete process.env.NUXT_SESSION_SECRET
    delete process.env.GAMES_LAB_SESSION_SECRET
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    clearLoginRateLimits()
  })

  it('fails closed when no sync password is configured', async () => {
    const sessionEvent = createMockEvent({ url: '/api/auth/session' })
    expect(isCloudSyncConfigured(sessionEvent)).toBe(false)
    expect(await sessionHandler(sessionEvent)).toEqual({
      configured: false,
      authenticated: false,
    })

    const loginEvent = createMockEvent({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'anything' }),
    })
    await expect(loginHandler(loginEvent)).rejects.toMatchObject({ statusCode: 503 })
  })

  it('verifies passwords, sets HttpOnly session cookie, validates session, and logs out', async () => {
    process.env.NUXT_SYNC_PASSWORD = 'super-secret-passphrase'
    process.env.NUXT_SESSION_SECRET = 'signing-key-2026'

    const badLogin = createMockEvent({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ password: 'wrong' }),
    })
    await expect(loginHandler(badLogin)).rejects.toMatchObject({ statusCode: 401 })

    const goodLogin = createMockEvent({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.10',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ password: 'super-secret-passphrase' }),
    })
    const loginRes = await loginHandler(goodLogin)
    expect(loginRes).toEqual({ configured: true, authenticated: true })

    const setCookieHeader = goodLogin.node.res.getHeader('set-cookie')
    const cookieString = Array.isArray(setCookieHeader)
      ? setCookieHeader.join('; ')
      : String(setCookieHeader ?? '')
    expect(cookieString).toContain(`${SYNC_COOKIE_NAME}=v1.`)
    expect(cookieString).toContain('HttpOnly')
    expect(cookieString).toContain('SameSite=Lax')
    expect(cookieString).toContain('Secure')

    const tokenMatch = cookieString.match(new RegExp(`${SYNC_COOKIE_NAME}=([^;]+)`))
    const token = tokenMatch?.[1]
    expect(token).toBeTruthy()

    const authedSessionEvent = createMockEvent({
      url: '/api/auth/session',
      headers: { cookie: `${SYNC_COOKIE_NAME}=${token}` },
    })
    expect(isSyncAuthenticated(authedSessionEvent)).toBe(true)
    expect(await sessionHandler(authedSessionEvent)).toEqual({
      configured: true,
      authenticated: true,
    })

    const logoutEvent = createMockEvent({ method: 'POST', url: '/api/auth/logout' })
    expect(await logoutHandler(logoutEvent)).toEqual({ configured: true, authenticated: false })
  })

  it('rejects tampered or expired session tokens and enforces rate limiting', async () => {
    process.env.NUXT_SYNC_PASSWORD = 'correct-password'

    const event = createMockEvent()
    expect(verifySyncPassword(event, 'correct-password')).toBe(true)
    expect(verifySyncPassword(event, 'wrong-password')).toBe(false)

    const validToken = createSessionToken(event, 1_000_000)
    expect(verifySessionToken(event, validToken, 1_000_000)).toBe(true)
    expect(verifySessionToken(event, `${validToken}tampered`, 1_000_000)).toBe(false)
    expect(verifySessionToken(event, validToken, 1_000_000 + 60 * 60 * 24 * 31 * 1000)).toBe(false)
    expect(verifySessionToken(event, 'v2.invalid', 1_000_000)).toBe(false)

    for (let i = 0; i < 8; i++) {
      const attempt = createMockEvent({
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.5' },
        body: JSON.stringify({ password: 'nope' }),
      })
      await expect(loginHandler(attempt)).rejects.toMatchObject({ statusCode: 401 })
    }

    const blocked = createMockEvent({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.5' },
      body: JSON.stringify({ password: 'correct-password' }),
    })
    await expect(loginHandler(blocked)).rejects.toMatchObject({ statusCode: 429 })
  })
})
