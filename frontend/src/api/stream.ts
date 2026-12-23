import { ApiError, getToken, setToken } from './client'
import type { ChatRequest, Citation, SearchEvent } from './types'

export interface SseEvent {
  event: string
  data: unknown
}

export function parseSseBuffer(buffer: string): { events: SseEvent[]; rest: string } {
  const blocks = buffer.split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: SseEvent[] = []
  for (const block of blocks) {
    if (!block.trim()) continue
    let event = 'message'
    const dataLines: string[] = []
    for (const rawLine of block.split('\n')) {
      const line = rawLine.replace(/\r$/, '')
      if (line.startsWith('event:')) {
        event = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }
    if (dataLines.length === 0) continue
    try {
      events.push({ event, data: JSON.parse(dataLines.join('\n')) })
    } catch {
      // 无法解析的块直接跳过
    }
  }
  return { events, rest }
}

export interface ChatStreamHandlers {
  onMeta?: (data: { conversation_id: number; user_message_id: number; title: string }) => void
  onReasoning?: (data: { delta: string }) => void
  onContent?: (data: { delta: string }) => void
  onSearch?: (data: SearchEvent) => void
  onAnnotations?: (data: { items: Citation[] }) => void
  onDone?: (data: { message_id: number; finish_reason: string; usage: Record<string, unknown> }) => void
  onError?: (data: { message: string }) => void
}

export async function streamChat(
  body: ChatRequest,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  })

  if (!response.ok) {
    let detail = '请求失败'
    try {
      const data = await response.json()
      if (data && typeof data.detail === 'string') {
        detail = data.detail
      }
    } catch {
      // 响应不是 JSON 时使用默认错误信息
    }
    if (response.status === 401) {
      setToken(null)
      window.dispatchEvent(new Event('auth:expired'))
    }
    throw new ApiError(response.status, detail)
  }

  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parsed = parseSseBuffer(buffer)
      buffer = parsed.rest
      for (const { event, data } of parsed.events) {
        if (event === 'meta') handlers.onMeta?.(data as Parameters<NonNullable<ChatStreamHandlers['onMeta']>>[0])
        else if (event === 'reasoning') handlers.onReasoning?.(data as { delta: string })
        else if (event === 'content') handlers.onContent?.(data as { delta: string })
        else if (event === 'search') handlers.onSearch?.(data as SearchEvent)
        else if (event === 'annotations') handlers.onAnnotations?.(data as { items: Citation[] })
        else if (event === 'done') {
          handlers.onDone?.(
            data as { message_id: number; finish_reason: string; usage: Record<string, unknown> },
          )
        } else if (event === 'error') handlers.onError?.(data as { message: string })
      }
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // 忽略释放锁异常
    }
  }
}
