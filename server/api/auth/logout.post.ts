import { defineEventHandler, setHeader } from 'h3'
import { clearSyncSessionCookie, isCloudSyncConfigured } from '../../utils/sync-auth'

export default defineEventHandler((event) => {
  setHeader(event, 'cache-control', 'no-store')
  clearSyncSessionCookie(event)

  return {
    configured: isCloudSyncConfigured(event),
    authenticated: false,
  }
})
