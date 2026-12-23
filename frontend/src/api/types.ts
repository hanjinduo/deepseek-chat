export interface User {
  id: number
  username: string
}

export interface AuthResponse {
  access_token: string
  token_type: string
  user: User
}

export interface Conversation {
  id: number
  title: string
  model: string
  created_at: string
  updated_at: string
}

export interface Citation {
  url: string
  title: string
  start_index?: number
  end_index?: number
}

export interface Message {
  id: number
  role: 'user' | 'assistant'
  content: string
  reasoning_content: string | null
  annotations: Citation[] | null
  model: string | null
  thinking: boolean
  search: boolean
  created_at: string
}

export type ModelId = 'deepseek-flash' | 'deepseek-v4-pro'

export interface ChatRequest {
  conversation_id: number
  content: string
  model: ModelId
  thinking: boolean
  search: boolean
}

export interface SearchSource {
  type?: string
  url: string
  title?: string
  snippet?: string
  site_name?: string
  site_icon?: string
  published_at?: string
}

export interface SearchCall {
  index?: number
  id?: string
  type?: string
  kind?: string
  action?: { type: string; queries?: string[]; url?: string; pattern?: string }
  status?: string
  sources?: SearchSource[]
  page?: { url: string; title?: string; published_at?: string }
  error?: { code: string }
}

export interface SearchEvent {
  type: 'step_reasoning_done' | 'call_started' | 'call_completed'
  step?: number
  call?: SearchCall
}
