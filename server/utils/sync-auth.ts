import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import process from 'node:process'
import { createError, deleteCookie, getCookie, getRequestHeader, type H3Event, setCookie } from 'h3'

export const SYNC_COOKIE_NAME = 'games_lab_sync'
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 days

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000 // 10 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 8

interface RateLimitEntry {
  count: number
  resetAt: number
}

const loginAttempts = new Map<string, RateLimitEntry>()

const sha256Buffer = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest()

const safeStringEqual = (a: string, b: string): boolean => {
  const hashA = sha256Buffer(a)
  const hashB = sha256Buffer(b)
  return timingSafeEqual(hashA, hashB)
}

export const getConfiguredSyncPassword = (event: H3Event): string => {
  const config = useRuntimeConfig(event)
  const raw =
    process.env.NUXT_SYNC_PASSWORD ??
    process.env.GAMES_LAB_SYNC_PASSWORD ??
    (typeof config.syncPassword === 'string' ? config.syncPassword : '')
  return raw.trim()
}

export const isCloudSyncConfigured = (event: H3Event): boolean =>
  getConfiguredSyncPassword(event).length > 0

const getSigningKey = (event: H3Event): Buffer => {
  const config = useRuntimeConfig(event)
  const explicitSecret = (
    process.env.NUXT_SESSION_SECRET ??
    process.env.GAMES_LAB_SESSION_SECRET ??
    (typeof config.sessionSecret === 'string' ? config.sessionSecret : '')
  ).trim()

  if (explicitSecret.length > 0) {
    return sha256Buffer(`games-lab-session-secret:${explicitSecret}`)
  }

  return sha256Buffer(`games-lab-derived-secret:${getConfiguredSyncPassword(event)}`)
}

const signPayload = (payload: string, key: Buffer): string =>
  createHmac('sha256', key).update(payload, 'utf8').digest('hex')

export const createSessionToken = (event: H3Event, nowMs = Date.now()): string => {
  const expiresAt = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS
  const payload = `v1.${expiresAt}`
  const signature = signPayload(payload, getSigningKey(event))
  return `${payload}.${signature}`
}

export const verifySessionToken = (
  event: H3Event,
  token: string | undefined,
  nowMs = Date.now(),
): boolean => {
  if (!token || !isCloudSyncConfigured(event)) {
    return false
  }

  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return false
  }

  const expiresAt = Number(parts[1])
  const providedSig = parts[2]
  if (!Number.isInteger(expiresAt) || !providedSig) {
    return false
  }

  if (expiresAt <= Math.floor(nowMs / 1000)) {
    return false
  }

  const expectedSig = signPayload(`v1.${expiresAt}`, getSigningKey(event))
  return safeStringEqual(providedSig, expectedSig)
}

export const verifySyncPassword = (event: H3Event, candidate: string): boolean => {
  const configured = getConfiguredSyncPassword(event)
  if (!configured || !candidate) {
    return false
  }
  return safeStringEqual(candidate, configured)
}

const shouldUseSecureCookie = (event: H3Event): boolean => {
  const forwardedProto = getRequestHeader(event, 'x-forwarded-proto')
  if (forwardedProto) {
    return forwardedProto.split(',')[0]?.trim() === 'https'
  }
  return process.env.NODE_ENV === 'production'
}

export const setSyncSessionCookie = (event: H3Event): void => {
  const token = createSessionToken(event)
  setCookie(event, SYNC_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(event),
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  })
}

export const clearSyncSessionCookie = (event: H3Event): void => {
  deleteCookie(event, SYNC_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(event),
    path: '/',
  })
}

export const isSyncAuthenticated = (event: H3Event): boolean => {
  const token = getCookie(event, SYNC_COOKIE_NAME)
  return verifySessionToken(event, token)
}

export const requireSyncConfigured = (event: H3Event): void => {
  if (!isCloudSyncConfigured(event)) {
    throw createError({
      statusCode: 503,
      statusMessage: 'La synchronisation cloud nest pas configuree sur ce serveur',
    })
  }
}

export const requireSyncAuth = (event: H3Event): void => {
  requireSyncConfigured(event)
  if (!isSyncAuthenticated(event)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Authentification requise pour acceder aux sauvegardes cloud',
    })
  }
}

export const getClientRateLimitKey = (event: H3Event): string => {
  const forwardedFor = getRequestHeader(event, 'x-forwarded-for')
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || 'unknown'
  }
  return event.node.req.socket?.remoteAddress || 'unknown'
}

export const assertLoginRateLimit = (event: H3Event, nowMs = Date.now()): void => {
  const key = getClientRateLimitKey(event)
  const current = loginAttempts.get(key)

  if (current && current.resetAt <= nowMs) {
    loginAttempts.delete(key)
    return
  }

  if (current && current.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Trop de tentatives. Reessayez dans quelques minutes.',
    })
  }
}

export const recordFailedLogin = (event: H3Event, nowMs = Date.now()): void => {
  const key = getClientRateLimitKey(event)
  const current = loginAttempts.get(key)
  if (!current || current.resetAt <= nowMs) {
    loginAttempts.set(key, { count: 1, resetAt: nowMs + RATE_LIMIT_WINDOW_MS })
    return
  }
  current.count += 1
}

export const resetFailedLogin = (event: H3Event): void => {
  loginAttempts.delete(getClientRateLimitKey(event))
}

export const clearLoginRateLimits = (): void => {
  loginAttempts.clear()
}
