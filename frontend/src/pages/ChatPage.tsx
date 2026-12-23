import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { conversationsApi } from '../api/endpoints'
import { streamChat } from '../api/stream'
import type { Conversation, ModelId } from '../api/types'
import ChatInput from '../components/ChatInput'
import MessageList from '../components/MessageList'
import Sidebar from '../components/Sidebar'
import { useAuth } from '../context/AuthContext'
import { fromApiMessage } from '../types/ui'
import type { UiMessage } from '../types/ui'

function emptyAssistant(id: number): UiMessage {
  return {
    id,
    role: 'assistant',
    content: '',
    reasoning: '',
    annotations: [],
    searchEvents: [],
    error: null,
    streaming: true,
  }
}

function toModelId(value: string | undefined): ModelId {
  return value === 'deepseek-v4-pro' ? 'deepseek-v4-pro' : 'deepseek-flash'
}

export default function ChatPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [model, setModel] = useState<ModelId>('deepseek-flash')
  const [thinking, setThinking] = useState(false)
  const [search, setSearch] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const loadSeqRef = useRef(0)
  const tempIdRef = useRef(-1)

  const loadMessages = async (id: number) => {
    const seq = ++loadSeqRef.current
    try {
      const list = await conversationsApi.messages(id)
      if (seq === loadSeqRef.current) {
        setMessages(list.map(fromApiMessage))
      }
    } catch {
      if (seq === loadSeqRef.current) {
        setMessages([])
      }
    }
  }

  useEffect(() => {
    let cancelled = false
    conversationsApi
      .list()
      .then((list) => {
        if (cancelled) return
        setConversations(list)
        if (list.length > 0) {
          setActiveId(list[0].id)
          setModel(toModelId(list[0].model))
          void loadMessages(list[0].id)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null

  const handleSelect = (id: number) => {
    if (id === activeId) return
    abortRef.current?.abort()
    abortRef.current = null
    setStreaming(false)
    const target = conversations.find((c) => c.id === id)
    if (target) {
      const targetModel = toModelId(target.model)
      setModel(targetModel)
      // 联网搜索仅支持 Flash：切换会话恢复的模型不支持搜索时关闭搜索，保持不变量
      if (search && targetModel !== 'deepseek-flash') {
        setSearch(false)
      }
    }
    setActiveId(id)
    setMessages([])
    void loadMessages(id)
  }

  const handleCreate = async () => {
    abortRef.current?.abort()
    abortRef.current = null
    setStreaming(false)
    loadSeqRef.current++
    const conversation = await conversationsApi.create(model)
    setConversations((prev) => [conversation, ...prev])
    setActiveId(conversation.id)
    setMessages([])
  }

  const handleRename = async (id: number, title: string) => {
    const updated = await conversationsApi.rename(id, title)
    setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)))
  }

  const handleDelete = async (id: number) => {
    if (!window.confirm('确定删除该会话吗？')) return
    const deletingActive = activeId === id
    if (deletingActive) {
      abortRef.current?.abort()
      abortRef.current = null
      setStreaming(false)
      loadSeqRef.current++
    }
    await conversationsApi.remove(id)
    const next = conversations.filter((c) => c.id !== id)
    setConversations(next)
    if (deletingActive) {
      if (next.length > 0) {
        const nextConv = next[0]
        setActiveId(nextConv.id)
        setModel(toModelId(nextConv.model))
        setMessages([])
        void loadMessages(nextConv.id)
      } else {
        setActiveId(null)
        setMessages([])
      }
    }
  }

  const handleSend = async (raw: string) => {
    const content = raw.trim()
    if (!content || streaming) return
    let convId = activeId
    if (convId === null) {
      try {
        const created = await conversationsApi.create(model)
        setConversations((prev) => [created, ...prev])
        setActiveId(created.id)
        convId = created.id
      } catch {
        return
      }
    }
    const targetId = convId
    // 防御：开启联网搜索时始终使用 Flash，绝不发出 search + v4-pro 的非法组合
    const sentModel: ModelId = search ? 'deepseek-flash' : model

    const userTempId = tempIdRef.current--
    const assistantTempId = tempIdRef.current--
    const userMessage: UiMessage = {
      id: userTempId,
      role: 'user',
      content,
      reasoning: '',
      annotations: [],
      searchEvents: [],
      error: null,
      streaming: false,
    }
    const assistantMessage = emptyAssistant(assistantTempId)
    setMessages((prev) => [...prev, userMessage, assistantMessage])
    setStreaming(true)

    const controller = new AbortController()
    abortRef.current = controller
    const draft = { content: '', reasoning: '' }
    let rafId: number | null = null
    const flush = () => {
      rafId = null
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId ? { ...m, content: draft.content, reasoning: draft.reasoning } : m,
        ),
      )
    }
    const schedule = () => {
      if (rafId !== null) return
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(flush)
      } else {
        rafId = window.setTimeout(flush, 0)
      }
    }

    try {
      await streamChat(
        { conversation_id: targetId, content, model: sentModel, thinking, search },
        {
          onMeta: (data) => {
            setConversations((prev) =>
              prev.map((c) => (c.id === targetId ? { ...c, title: data.title } : c)),
            )
          },
          onReasoning: (data) => {
            draft.reasoning += data.delta
            schedule()
          },
          onContent: (data) => {
            draft.content += data.delta
            schedule()
          },
          onSearch: (data) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId ? { ...m, searchEvents: [...m.searchEvents, data] } : m,
              ),
            )
          },
          onAnnotations: (data) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantTempId ? { ...m, annotations: data.items } : m)),
            )
          },
          onDone: (data) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId
                  ? {
                      ...m,
                      id: data.message_id,
                      content: draft.content,
                      reasoning: draft.reasoning,
                      streaming: false,
                    }
                  : m,
              ),
            )
            setConversations((prev) => {
              const current = prev.find((c) => c.id === targetId)
              if (!current) return prev
              return [
                { ...current, model: sentModel, updated_at: new Date().toISOString() },
                ...prev.filter((c) => c.id !== targetId),
              ]
            })
          },
          onError: (data) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantTempId
                  ? {
                      ...m,
                      content: draft.content,
                      reasoning: draft.reasoning,
                      error: data.message,
                      streaming: false,
                    }
                  : m,
              ),
            )
          },
        },
        controller.signal,
      )
    } catch (err) {
      if ((err as Error).name !== 'AbortError' && !controller.signal.aborted) {
        const message = err instanceof ApiError ? err.message : '服务异常，请稍后重试'
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantTempId
              ? {
                  ...m,
                  content: draft.content,
                  reasoning: draft.reasoning,
                  error: message,
                  streaming: false,
                }
              : m,
          ),
        )
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setStreaming(false)
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setStreaming(false)
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false, stopped: true } : m)),
    )
  }

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <div className="flex h-full bg-white">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onRename={handleRename}
        onDelete={handleDelete}
        username={user?.username ?? ''}
        onLogout={handleLogout}
      />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-gray-100 px-6 py-3 text-sm text-gray-500">
          {activeConversation ? activeConversation.title : '新对话'}
        </header>
        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-gray-400">
              选择或新建对话开始聊天
            </div>
          ) : (
            <MessageList messages={messages} />
          )}
        </div>
        <ChatInput
          onSend={handleSend}
          onStop={handleStop}
          streaming={streaming}
          model={model}
          onModelChange={setModel}
          thinking={thinking}
          onThinkingChange={setThinking}
          search={search}
          onSearchChange={setSearch}
        />
      </main>
    </div>
  )
}
