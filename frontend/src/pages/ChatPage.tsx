import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { conversationsApi } from '../api/endpoints'
import type { Conversation } from '../api/types'
import Sidebar from '../components/Sidebar'
import { useAuth } from '../context/AuthContext'

export default function ChatPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    conversationsApi
      .list()
      .then((list) => {
        if (cancelled) return
        setConversations(list)
        if (list.length > 0) {
          setActiveId(list[0].id)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null

  const handleCreate = async () => {
    const conversation = await conversationsApi.create('deepseek-flash')
    setConversations((prev) => [conversation, ...prev])
    setActiveId(conversation.id)
  }

  const handleRename = async (id: number, title: string) => {
    const updated = await conversationsApi.rename(id, title)
    setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)))
  }

  const handleDelete = async (id: number) => {
    if (!window.confirm('确定删除该会话吗？')) return
    await conversationsApi.remove(id)
    const next = conversations.filter((c) => c.id !== id)
    setConversations(next)
    if (activeId === id) {
      setActiveId(next.length > 0 ? next[0].id : null)
    }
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
        onSelect={setActiveId}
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
        <div className="flex flex-1 items-center justify-center text-sm text-gray-400">
          选择或新建对话开始聊天
        </div>
      </main>
    </div>
  )
}
