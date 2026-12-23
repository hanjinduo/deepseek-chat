import { Pencil, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { Conversation } from '../api/types'

interface ConversationItemProps {
  conversation: Conversation
  active: boolean
  onSelect: () => void
  onRename: (title: string) => void
  onDelete: () => void
}

export default function ConversationItem({
  conversation,
  active,
  onSelect,
  onRename,
  onDelete,
}: ConversationItemProps) {
  const [editing, setEditing] = useState(false)
  const editingRef = useRef(false)
  const [draft, setDraft] = useState(conversation.title)

  const startEditing = () => {
    editingRef.current = true
    setDraft(conversation.title)
    setEditing(true)
  }

  const commit = () => {
    if (!editingRef.current) return
    editingRef.current = false
    const title = draft.trim()
    if (title && title !== conversation.title) {
      onRename(title)
    }
    setEditing(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter') {
      commit()
    } else if (event.key === 'Escape') {
      editingRef.current = false
      setEditing(false)
    }
  }

  if (editing) {
    return (
      <div className="px-2 py-1">
        <input
          aria-label="会话名称"
          className="w-full rounded-lg border border-blue-400 bg-white px-2 py-1.5 text-sm outline-none"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={commit}
          autoFocus
        />
      </div>
    )
  }

  return (
    <div
      className={`group flex cursor-pointer items-center gap-1 rounded-lg px-3 py-2 text-sm ${
        active ? 'bg-gray-200 text-gray-900' : 'text-gray-700 hover:bg-gray-100'
      }`}
      onClick={onSelect}
    >
      <span className="min-w-0 flex-1 truncate">{conversation.title}</span>
      <button
        type="button"
        aria-label="重命名会话"
        className="rounded p-1 text-gray-400 opacity-0 hover:text-gray-700 group-hover:opacity-100"
        onClick={(e) => {
          e.stopPropagation()
          startEditing()
        }}
      >
        <Pencil size={14} />
      </button>
      <button
        type="button"
        aria-label="删除会话"
        className="rounded p-1 text-gray-400 opacity-0 hover:text-red-600 group-hover:opacity-100"
        onClick={(e) => {
          e.stopPropagation()
          onDelete()
        }}
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
}
