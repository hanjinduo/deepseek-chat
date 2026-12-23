import { apiFetch } from './client'
import type { AuthResponse, Conversation, Message, ModelId, User } from './types'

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

export const conversationsApi = {
  list(): Promise<Conversation[]> {
    return apiFetch<Conversation[]>('/api/conversations')
  },
  create(model: ModelId = 'deepseek-flash'): Promise<Conversation> {
    return apiFetch<Conversation>('/api/conversations', {
      method: 'POST',
      body: { model },
    })
  },
  rename(id: number, title: string): Promise<Conversation> {
    return apiFetch<Conversation>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: { title },
    })
  },
  remove(id: number): Promise<void> {
    return apiFetch<void>(`/api/conversations/${id}`, { method: 'DELETE' })
  },
  messages(id: number): Promise<Message[]> {
    return apiFetch<Message[]>(`/api/conversations/${id}/messages`)
  },
}
