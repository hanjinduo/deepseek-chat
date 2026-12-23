import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './client'
import { parseSseBuffer, streamChat } from './stream'

describe('parseSseBuffer', () => {
  it('parses split blocks and multiple events', () => {
    const first = parseSseBuffer('event: content\ndata: {"delta":"a"}\n\nevent: done\ndata: {"me')
    expect(first.events).toEqual([{ event: 'content', data: { delta: 'a' } }])
    expect(first.rest).toBe('event: done\ndata: {"me')
    const second = parseSseBuffer(first.rest + 'ssage_id":1}\n\n')
    expect(second.events).toEqual([{ event: 'done', data: { message_id: 1 } }])
    expect(second.rest).toBe('')
  })
})

describe('streamChat', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('dispatches parsed events to handlers', async () => {
    const encoder = new TextEncoder()
    const payload =
      'event: meta\ndata: {"conversation_id":1,"user_message_id":2,"title":"你好"}\n\n' +
      'event: content\ndata: {"delta":"hi"}\n\n' +
      'event: done\ndata: {"message_id":3,"finish_reason":"stop","usage":{}}\n\n'
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(payload.slice(0, 20)))
        controller.enqueue(encoder.encode(payload.slice(20)))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, { status: 200 })))
    const onMeta = vi.fn()
    const onContent = vi.fn()
    const onDone = vi.fn()
    await streamChat(
      { conversation_id: 1, content: 'hi', model: 'deepseek-flash', thinking: false, search: false },
      { onMeta, onContent, onDone },
    )
    expect(onMeta).toHaveBeenCalledWith({ conversation_id: 1, user_message_id: 2, title: '你好' })
    expect(onContent).toHaveBeenCalledWith({ delta: 'hi' })
    expect(onDone).toHaveBeenCalledWith({ message_id: 3, finish_reason: 'stop', usage: {} })
  })

  it('throws ApiError with backend detail on non-2xx', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: '联网搜索仅支持 Flash 模型' }), { status: 400 }),
      ),
    )
    await expect(
      streamChat(
        { conversation_id: 1, content: 'hi', model: 'deepseek-v4-pro', thinking: false, search: true },
        {},
      ),
    ).rejects.toMatchObject({ status: 400, message: '联网搜索仅支持 Flash 模型' })
    await expect(
      streamChat(
        { conversation_id: 1, content: 'hi', model: 'deepseek-v4-pro', thinking: false, search: true },
        {},
      ),
    ).rejects.toBeInstanceOf(ApiError)
  })
})
