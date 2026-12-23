import { Search } from 'lucide-react'
import type { SearchEvent } from '../api/types'
import { collectSearchInfo } from '../lib/search'

export default function SearchSteps({ events }: { events: SearchEvent[] }) {
  if (events.length === 0) return null
  const info = collectSearchInfo(events)

  let status: string
  if (info.active) {
    status = `正在搜索：${info.queries.join('、')}`
  } else if (info.failed) {
    status = '搜索失败，已基于模型知识回答'
  } else {
    status = `已搜索 ${info.sources.length} 个来源`
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs text-gray-500">
      <div className="flex items-center gap-1.5">
        <Search size={13} />
        <span>{status}</span>
      </div>
      {info.sources.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {info.sources.map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-gray-600 hover:text-blue-600"
            >
              {source.title}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
