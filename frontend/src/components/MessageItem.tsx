import type { UiMessage } from '../types/ui'
import MarkdownRenderer from './MarkdownRenderer'
import ThinkingBlock from './ThinkingBlock'

export default function MessageItem({ message }: { message: UiMessage }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-blue-50 px-4 py-2 text-gray-800">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {message.reasoning && (
        <ThinkingBlock content={message.reasoning} streaming={message.streaming} />
      )}
      <MarkdownRenderer content={message.content} />
      {message.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {message.error}
        </p>
      )}
      {message.stopped && <p className="text-xs text-gray-400">已停止</p>}
    </div>
  )
}
