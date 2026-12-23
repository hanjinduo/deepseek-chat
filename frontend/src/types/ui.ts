import type { Citation, Message, SearchEvent } from '../api/types'

export interface UiMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  reasoning: string
  annotations: Citation[]
  searchEvents: SearchEvent[]
  error: string | null
  streaming: boolean
  stopped?: boolean
}

export function fromApiMessage(message: Message): UiMessage {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    reasoning: message.reasoning_content ?? '',
    annotations: message.annotations ?? [],
    searchEvents: [],
    error: null,
    streaming: false,
  }
}
