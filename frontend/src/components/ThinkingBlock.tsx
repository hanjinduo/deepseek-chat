import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import MarkdownRenderer from './MarkdownRenderer'

interface ThinkingBlockProps {
  content: string
  streaming: boolean
}

export default function ThinkingBlock({ content, streaming }: ThinkingBlockProps) {
  const [open, setOpen] = useState(streaming)

  // 思考流式输出时展开，生成结束后自动收起
  useEffect(() => {
    setOpen(streaming)
  }, [streaming])

  const label = streaming ? '深度思考中…' : '已深度思考'

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-xs text-gray-500 hover:text-gray-700"
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {label}
      </button>
      {open && (
        <div className="border-t border-gray-200 px-3 py-2 text-sm text-gray-500">
          <MarkdownRenderer content={content} />
        </div>
      )}
    </div>
  )
}
