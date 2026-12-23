import { ArrowUp, Square } from 'lucide-react'
import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { ModelId } from '../api/types'

interface ChatInputProps {
  onSend: (content: string) => void
  onStop: () => void
  streaming: boolean
  disabled?: boolean
  model: ModelId
  onModelChange: (model: ModelId) => void
  thinking: boolean
  onThinkingChange: (value: boolean) => void
  search: boolean
  onSearchChange: (value: boolean) => void
}

export default function ChatInput(props: ChatInputProps) {
  const { onSend, onStop, streaming, disabled } = props
  const [text, setText] = useState('')
  const unavailable = streaming || Boolean(disabled)

  const submit = () => {
    const content = text.trim()
    if (!content || unavailable) return
    onSend(content)
    setText('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  const handleSearchToggle = () => {
    const next = !props.search
    if (next && props.model !== 'deepseek-flash') {
      props.onModelChange('deepseek-flash')
    }
    props.onSearchChange(next)
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-6">
      <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
        <textarea
          placeholder="给 DeepSeek 发送消息"
          rows={2}
          className="w-full resize-none border-0 bg-transparent px-1 text-sm text-gray-800 outline-none placeholder:text-gray-400"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={unavailable}
        />
        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={props.thinking}
              onClick={() => props.onThinkingChange(!props.thinking)}
              disabled={unavailable}
              className={`rounded-full border px-3 py-1 text-xs transition disabled:opacity-50 ${
                props.thinking
                  ? 'border-blue-200 bg-blue-50 text-blue-600'
                  : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              深度思考
            </button>
            <button
              type="button"
              aria-pressed={props.search}
              onClick={handleSearchToggle}
              disabled={unavailable}
              className={`rounded-full border px-3 py-1 text-xs transition disabled:opacity-50 ${
                props.search
                  ? 'border-blue-200 bg-blue-50 text-blue-600'
                  : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              联网搜索
            </button>
            {props.search && (
              <span className="text-[11px] text-gray-400">联网搜索仅支持 Flash 模型</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="模型"
              value={props.model}
              onChange={(e) => props.onModelChange(e.target.value as ModelId)}
              disabled={streaming || props.search}
              className="rounded-full border border-gray-200 bg-white px-3 py-1 text-xs text-gray-600 outline-none disabled:opacity-50"
            >
              <option value="deepseek-flash">DeepSeek-V4.1-Flash</option>
              <option value="deepseek-v4-pro">DeepSeek-V4-Pro</option>
            </select>
            {streaming ? (
              <button
                type="button"
                aria-label="停止"
                onClick={onStop}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700"
              >
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="发送"
                onClick={submit}
                disabled={!text.trim() || Boolean(disabled)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400"
              >
                <ArrowUp size={18} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
