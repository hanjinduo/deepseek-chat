import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, Message } from '../api/types'
import { renderWithAuth } from '../test/utils'
import ChatPage from './ChatPage'

vi.mock('../api/endpoints', () => ({
  authApi: {
    me: vi.fn().mockResolvedValue({ id: 1, username: 'alice' }),
  },
  conversationsApi: {
    list: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
    remove: vi.fn(),
    messages: vi.fn(),
  },
}))

vi.mock('../api/stream', () => ({
  streamChat: vi.fn(),
}))

import { conversationsApi } from '../api/endpoints'
import { streamChat } from '../api/stream'

const listMock = vi.mocked(conversationsApi.list)
const createMock = vi.mocked(conversationsApi.create)
const renameMock = vi.mocked(conversationsApi.rename)
const removeMock = vi.mocked(conversationsApi.remove)
const messagesMock = vi.mocked(conversationsApi.messages)
const streamChatMock = vi.mocked(streamChat)

function conv(id: number, title: string, model = 'deepseek-flash'): Conversation {
  return { id, title, model, created_at: '', updated_at: '' }
}

function message(id: number, role: Message['role'], content: string): Message {
  return {
    id,
    role,
    content,
    reasoning_content: null,
    annotations: null,
    model: role === 'assistant' ? 'deepseek-flash' : null,
    thinking: false,
    search: false,
    created_at: '',
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('deepseek_chat_token', 'tok')
  messagesMock.mockResolvedValue([])
})

describe('ChatPage conversations', () => {
  it('loads conversations, creates, renames and deletes with confirm', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    createMock.mockResolvedValue(conv(2, '新对话'))
    renameMock.mockResolvedValue(conv(1, '新名字'))
    removeMock.mockResolvedValue(undefined)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: '重命名会话' }))
    const input = screen.getByLabelText('会话名称')
    await userEvent.clear(input)
    await userEvent.type(input, '新名字{Enter}')
    await waitFor(() => expect(renameMock).toHaveBeenCalledWith(1, '新名字'))
    expect((await screen.findAllByText('新名字')).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: '新建对话' }))
    expect((await screen.findAllByText('新对话')).length).toBeGreaterThan(0)
    expect(createMock).toHaveBeenCalledWith('deepseek-flash')

    const deleteButtons = screen.getAllByRole('button', { name: '删除会话' })
    await userEvent.click(deleteButtons[0])
    expect(confirmSpy).toHaveBeenCalled()
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(2))
  })

  it('does not delete when confirm is cancelled', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: '删除会话' }))
    expect(confirmSpy).toHaveBeenCalled()
    expect(removeMock).not.toHaveBeenCalled()
    expect(screen.getAllByText('会话一').length).toBeGreaterThan(0)
  })
})

describe('ChatPage streaming', () => {
  it('loads history messages when a conversation is selected', async () => {
    listMock.mockResolvedValue([conv(1, '会话一'), conv(2, '会话二')])
    messagesMock.mockImplementation((id: number) =>
      Promise.resolve(
        id === 1
          ? [message(1, 'user', '历史问题'), message(2, 'assistant', '**回答**')]
          : [message(3, 'user', '第二个会话的问题')],
      ),
    )

    renderWithAuth(<ChatPage />)
    expect(await screen.findByText('历史问题')).toBeInTheDocument()
    expect(screen.getByText('回答').tagName).toBe('STRONG')

    await userEvent.click(screen.getByText('会话二'))
    expect(await screen.findByText('第二个会话的问题')).toBeInTheDocument()
  })

  it('streams assistant content and disables input until done', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    let finish!: () => void
    let capturedBody: unknown
    streamChatMock.mockImplementation((body, handlers) => {
      capturedBody = body
      handlers.onMeta?.({ conversation_id: 1, user_message_id: 10, title: '你好' })
      handlers.onReasoning?.({ delta: '思考中' })
      handlers.onContent?.({ delta: '## 标题' })
      return new Promise<void>((resolve) => {
        finish = () => {
          handlers.onDone?.({ message_id: 11, finish_reason: 'stop', usage: {} })
          resolve()
        }
      })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    const box = screen.getByPlaceholderText('给 DeepSeek 发送消息')
    await userEvent.type(box, '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))

    await waitFor(() => expect(box).toBeDisabled())
    expect(screen.getByRole('button', { name: '停止' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '标题' })).toBeInTheDocument()
    expect(capturedBody).toEqual({
      conversation_id: 1,
      content: '你好',
      model: 'deepseek-flash',
      thinking: false,
      search: false,
    })

    await act(async () => {
      finish()
    })
    await waitFor(() => expect(box).not.toBeDisabled())
  })

  it('shows error bar and keeps already streamed content', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    streamChatMock.mockImplementation(async (_body, handlers) => {
      handlers.onContent?.({ delta: '部分' })
      handlers.onError?.({ message: 'DeepSeek API Key 无效' })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    const box = screen.getByPlaceholderText('给 DeepSeek 发送消息')
    await userEvent.type(box, '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('DeepSeek API Key 无效')
    expect(screen.getByText('部分')).toBeInTheDocument()
    await waitFor(() => expect(box).not.toBeDisabled())
  })

  it('stop aborts the stream and marks message stopped', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    let capturedSignal: AbortSignal | undefined
    streamChatMock.mockImplementation((_body, _handlers, signal) => {
      capturedSignal = signal
      return new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve())
      })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    const box = screen.getByPlaceholderText('给 DeepSeek 发送消息')
    await userEvent.type(box, '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))

    const stopButton = await screen.findByRole('button', { name: '停止' })
    await userEvent.click(stopButton)
    expect(capturedSignal?.aborted).toBe(true)
    expect(await screen.findByText('已停止')).toBeInTheDocument()
    await waitFor(() => expect(box).not.toBeDisabled())
  })

  it('sends thinking flag and renders reasoning panel', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    let capturedBody: { thinking: boolean } | undefined
    let emitContent!: () => void
    let finish!: () => void
    streamChatMock.mockImplementation((body, handlers) => {
      capturedBody = body
      handlers.onReasoning?.({ delta: '推理过程' })
      emitContent = () => handlers.onContent?.({ delta: '正文内容' })
      return new Promise<void>((resolve) => {
        finish = () => {
          handlers.onDone?.({ message_id: 5, finish_reason: 'stop', usage: {} })
          resolve()
        }
      })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: '深度思考' }))
    await userEvent.type(screen.getByPlaceholderText('给 DeepSeek 发送消息'), '想一想')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))

    await waitFor(() => expect(capturedBody?.thinking).toBe(true))
    expect(await screen.findByText('推理过程')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /深度思考中/ })).toHaveAttribute('aria-expanded', 'true')

    // 正文开始输出后，思考面板应变为"已深度思考"并自动收起（此时整条消息仍在流式生成）
    await act(async () => {
      emitContent()
    })
    expect(await screen.findByText('正文内容')).toBeInTheDocument()
    const answeredButton = await screen.findByRole('button', { name: /已深度思考/ })
    expect(answeredButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: '停止' })).toBeInTheDocument()

    await act(async () => {
      finish()
    })
    await waitFor(() => expect(screen.queryByRole('button', { name: '停止' })).not.toBeInTheDocument())
  })

  it('loads next conversation history and model after deleting active conversation', async () => {
    listMock.mockResolvedValue([
      conv(1, '会话一', 'deepseek-flash'),
      conv(2, '会话二', 'deepseek-v4-pro'),
    ])
    messagesMock.mockImplementation((id: number) =>
      Promise.resolve(id === 1 ? [message(1, 'user', '旧会话问题')] : [message(2, 'user', '第二个会话的问题')]),
    )
    removeMock.mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getAllByRole('button', { name: '删除会话' })[0])

    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(1))
    expect(await screen.findByText('第二个会话的问题')).toBeInTheDocument()
    expect((screen.getByLabelText('模型') as HTMLSelectElement).value).toBe('deepseek-v4-pro')
  })

  it('turns off search when switching to a V4 Pro conversation', async () => {
    listMock.mockResolvedValue([
      conv(1, '会话一', 'deepseek-flash'),
      conv(2, '会话二', 'deepseek-v4-pro'),
    ])
    let capturedBody: { model: string; search: boolean } | undefined
    streamChatMock.mockImplementation(async (body, handlers) => {
      capturedBody = body
      handlers.onDone?.({ message_id: 20, finish_reason: 'stop', usage: {} })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: '联网搜索' }))
    expect(screen.getByRole('button', { name: '联网搜索' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByText('会话二'))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '联网搜索' })).toHaveAttribute('aria-pressed', 'false'),
    )
    const select = screen.getByLabelText('模型') as HTMLSelectElement
    expect(select.value).toBe('deepseek-v4-pro')
    expect(select).not.toBeDisabled()

    await userEvent.type(screen.getByPlaceholderText('给 DeepSeek 发送消息'), '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() =>
      expect(capturedBody).toMatchObject({ model: 'deepseek-v4-pro', search: false }),
    )
  })

  it('aborts streaming when deleting active conversation', async () => {
    listMock.mockResolvedValue([conv(1, '会话一'), conv(2, '会话二')])
    let capturedSignal: AbortSignal | undefined
    streamChatMock.mockImplementation((_body, _handlers, signal) => {
      capturedSignal = signal
      return new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve())
      })
    })
    removeMock.mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.type(screen.getByPlaceholderText('给 DeepSeek 发送消息'), '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))
    await screen.findByRole('button', { name: '停止' })

    await userEvent.click(screen.getAllByRole('button', { name: '删除会话' })[0])
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(1))
    expect(capturedSignal?.aborted).toBe(true)
  })

  it('restores conversation model on selection', async () => {
    listMock.mockResolvedValue([
      conv(1, '会话一', 'deepseek-flash'),
      conv(2, '会话二', 'deepseek-v4-pro'),
    ])

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    const select = screen.getByLabelText('模型') as HTMLSelectElement
    expect(select.value).toBe('deepseek-flash')
    await userEvent.click(screen.getByText('会话二'))
    await waitFor(() => expect(select.value).toBe('deepseek-v4-pro'))
  })

  it('sends selected model and creates conversations with current model', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    createMock.mockResolvedValue(conv(2, '新对话', 'deepseek-v4-pro'))
    let capturedBody: { model: string } | undefined
    streamChatMock.mockImplementation(async (body, handlers) => {
      capturedBody = body
      handlers.onDone?.({ message_id: 9, finish_reason: 'stop', usage: {} })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.selectOptions(screen.getByLabelText('模型'), 'deepseek-v4-pro')
    await userEvent.type(screen.getByPlaceholderText('给 DeepSeek 发送消息'), '你好')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(capturedBody).toMatchObject({ model: 'deepseek-v4-pro' }))

    await userEvent.selectOptions(screen.getByLabelText('模型'), 'deepseek-v4-pro')
    await userEvent.click(screen.getByRole('button', { name: '新建对话' }))
    await waitFor(() => expect(createMock).toHaveBeenCalledWith('deepseek-v4-pro'))
  })

  it('sends search flag and shows search steps and citations', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    let capturedBody: { search: boolean; model: string } | undefined
    streamChatMock.mockImplementation(async (body, handlers) => {
      capturedBody = body
      handlers.onSearch?.({
        type: 'call_started',
        step: 0,
        call: { id: 'c1', action: { type: 'search', queries: ['天气'] } },
      })
      handlers.onSearch?.({
        type: 'call_completed',
        step: 0,
        call: {
          id: 'c1',
          status: 'completed',
          sources: [{ type: 'url', url: 'https://a.com', title: '天气网' }],
        },
      })
      handlers.onAnnotations?.({ items: [{ url: 'https://b.com', title: 'B' }] })
      handlers.onContent?.({ delta: '答案' })
      handlers.onDone?.({ message_id: 12, finish_reason: 'stop', usage: {} })
    })

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.selectOptions(screen.getByLabelText('模型'), 'deepseek-v4-pro')
    await userEvent.click(screen.getByRole('button', { name: '联网搜索' }))
    const select = screen.getByLabelText('模型') as HTMLSelectElement
    expect(select.value).toBe('deepseek-flash')
    expect(select).toBeDisabled()
    expect(screen.getByText('联网搜索仅支持 Flash 模型')).toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText('给 DeepSeek 发送消息'), '今天天气')
    await userEvent.click(screen.getByRole('button', { name: '发送' }))

    await waitFor(() => expect(capturedBody).toMatchObject({ search: true, model: 'deepseek-flash' }))
    expect(await screen.findByText('已搜索 1 个来源')).toBeInTheDocument()
    const sourceLink = screen.getByRole('link', { name: 'B' })
    expect(sourceLink).toHaveAttribute('target', '_blank')
  })
})
