import { defineEventHandler, setHeader } from 'h3'
import { isCloudSyncConfigured, isSyncAuthenticated } from '../../utils/sync-auth'

export default defineEventHandler((event) => {
  setHeader(event, 'cache-control', 'no-store')

  return {
    configured: isCloudSyncConfigured(event),
    authenticated: isSyncAuthenticated(event),
  }
})
