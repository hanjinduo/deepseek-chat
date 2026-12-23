import { apiFetch } from './client'
import type { AuthResponse, User } from './types'

export const authApi = {
  register(username: string, password: string): Promise<AuthResponse> {
    return apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: { username, password },
    })
  },
  login(username: string, password: string): Promise<AuthResponse> {
    return apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    })
  },
  me(): Promise<User> {
    return apiFetch<User>('/api/auth/me')
  },
}
