import { createError, defineEventHandler, readBody, setHeader } from 'h3'
import {
  assertLoginRateLimit,
  recordFailedLogin,
  requireSyncConfigured,
  resetFailedLogin,
  setSyncSessionCookie,
  verifySyncPassword,
} from '../../utils/sync-auth'

interface LoginBody {
  password?: unknown
}

export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  requireSyncConfigured(event)
  assertLoginRateLimit(event)

  const body = (await readBody<LoginBody>(event).catch(() => null)) ?? {}
  const password = typeof body.password === 'string' ? body.password : ''

  if (!verifySyncPassword(event, password)) {
    recordFailedLogin(event)
    throw createError({
      statusCode: 401,
      statusMessage: 'Mot de passe incorrect',
    })
  }

  resetFailedLogin(event)
  setSyncSessionCookie(event)

  return {
    configured: true,
    authenticated: true,
  }
})
