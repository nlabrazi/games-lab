import { clearServerBiosMemoryCache } from '~/utils/bios-storage'

interface AuthSessionResponse {
  configured: boolean
  authenticated: boolean
}

export const useCloudAuth = () => {
  const configured = useState<boolean>('cloud-auth-configured', () => false)
  const authenticated = useState<boolean>('cloud-auth-authenticated', () => false)
  const isLoading = useState<boolean>('cloud-auth-loading', () => false)
  const initialized = useState<boolean>('cloud-auth-initialized', () => false)
  const errorMessage = useState<string>('cloud-auth-error', () => '')

  const refreshSession = async () => {
    if (import.meta.server) return
    isLoading.value = true
    errorMessage.value = ''
    try {
      const response = await fetch('/api/auth/session', { cache: 'no-store' })
      if (!response.ok) {
        configured.value = false
        authenticated.value = false
        return
      }
      const data = (await response.json()) as AuthSessionResponse
      configured.value = Boolean(data.configured)
      authenticated.value = Boolean(data.authenticated)
    } catch {
      configured.value = false
      authenticated.value = false
    } finally {
      isLoading.value = false
      initialized.value = true
    }
  }

  const login = async (password: string): Promise<boolean> => {
    isLoading.value = true
    errorMessage.value = ''
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { statusMessage?: string } | null
        errorMessage.value =
          body?.statusMessage ||
          (response.status === 429
            ? 'Trop de tentatives. Patientez quelques minutes.'
            : response.status === 503
              ? "La synchronisation cloud n'est pas configurée sur ce serveur."
              : 'Mot de passe incorrect.')
        authenticated.value = false
        return false
      }

      const data = (await response.json()) as AuthSessionResponse
      configured.value = Boolean(data.configured)
      authenticated.value = Boolean(data.authenticated)
      return authenticated.value
    } catch {
      errorMessage.value = 'Impossible de contacter le serveur.'
      return false
    } finally {
      isLoading.value = false
    }
  }

  const logout = async () => {
    isLoading.value = true
    errorMessage.value = ''
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } finally {
      clearServerBiosMemoryCache()
      authenticated.value = false
      isLoading.value = false
    }
  }

  return {
    configured,
    authenticated,
    isLoading,
    initialized,
    errorMessage,
    refreshSession,
    login,
    logout,
  }
}
