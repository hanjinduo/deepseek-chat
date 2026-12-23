import type { Citation, SearchEvent } from '../api/types'

export interface SearchInfo {
  active: boolean
  queries: string[]
  sources: { url: string; title: string }[]
  failed: boolean
}

export function collectSearchInfo(events: SearchEvent[]): SearchInfo {
  const started = new Set<string>()
  const completed = new Set<string>()
  const queries: string[] = []
  const sources: { url: string; title: string }[] = []
  const seenUrls = new Set<string>()
  let failed = false

  const keyOf = (event: SearchEvent) => event.call?.id ?? String(event.step ?? '')
  const addQuery = (query: string | undefined) => {
    if (query && !queries.includes(query)) queries.push(query)
  }

  for (const event of events) {
    const key = keyOf(event)
    if (event.type === 'call_started' && event.call) {
      started.add(key)
      const action = event.call.action
      if (action?.type === 'search') {
        action.queries?.forEach(addQuery)
      } else if (action?.type === 'open_page' && action.url) {
        addQuery(action.url)
      }
    } else if (event.type === 'call_completed' && event.call) {
      completed.add(key)
      if (event.call.status === 'failed') failed = true
      for (const source of event.call.sources ?? []) {
        if (source.url && !seenUrls.has(source.url)) {
          seenUrls.add(source.url)
          sources.push({ url: source.url, title: source.title ?? source.url })
        }
      }
    }
  }

  let active = false
  for (const key of started) {
    if (!completed.has(key)) active = true
  }
  return { active, queries, sources, failed }
}

export function dedupeCitations(items: Citation[]): Citation[] {
  const seen = new Set<string>()
  const result: Citation[] = []
  for (const item of items) {
    if (!item?.url || seen.has(item.url)) continue
    seen.add(item.url)
    result.push(item)
  }
  return result
}
