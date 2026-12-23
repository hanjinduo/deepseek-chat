import { Plus } from 'lucide-react'
import type { Conversation } from '../api/types'
import ConversationItem from './ConversationItem'

interface SidebarProps {
  conversations: Conversation[]
  activeId: number | null
  onSelect: (id: number) => void
  onCreate: () => void
  onRename: (id: number, title: string) => void
  onDelete: (id: number) => void
  username: string
  onLogout: () => void
}

export default function Sidebar({
  conversations,
  activeId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  username,
  onLogout,
}: SidebarProps) {
  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r border-gray-200 bg-gray-50">
      <div className="p-3">
        <button
          type="button"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-100"
          onClick={onCreate}
        >
          <Plus size={16} />
          新建对话
        </button>
      </div>
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2">
        {conversations.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-gray-400">还没有对话</p>
        )}
        {conversations.map((conversation) => (
          <ConversationItem
            key={conversation.id}
            conversation={conversation}
            active={conversation.id === activeId}
            onSelect={() => onSelect(conversation.id)}
            onRename={(title) => onRename(conversation.id, title)}
            onDelete={() => onDelete(conversation.id)}
          />
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-sm text-gray-600">
        <span className="truncate">{username}</span>
        <button type="button" className="text-gray-500 hover:text-gray-800" onClick={onLogout}>
          退出
        </button>
      </div>
    </aside>
  )
}
