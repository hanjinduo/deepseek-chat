import { dedupeCitations } from '../lib/search'
import type { UiMessage } from '../types/ui'
import MarkdownRenderer from './MarkdownRenderer'
import SearchSteps from './SearchSteps'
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

  const citations = dedupeCitations(message.annotations)

  return (
    <div className="space-y-2">
      {message.reasoning && (
        <ThinkingBlock
          content={message.reasoning}
          streaming={message.streaming && message.content.length === 0}
        />
      )}
      {message.searchEvents.length > 0 && <SearchSteps events={message.searchEvents} />}
      <MarkdownRenderer content={message.content} />
      {citations.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2">
          <p className="mb-1.5 text-xs text-gray-500">参考来源</p>
          <div className="flex flex-wrap gap-1.5">
            {citations.map((citation) => (
              <a
                key={citation.url}
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-600 hover:text-blue-600"
              >
                {citation.title || citation.url}
              </a>
            ))}
          </div>
        </div>
      )}
      {message.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {message.error}
        </p>
      )}
      {message.stopped && <p className="text-xs text-gray-400">已停止</p>}
    </div>
  )
}
