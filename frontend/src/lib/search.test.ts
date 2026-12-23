import { describe, expect, it } from 'vitest'
import { collectSearchInfo } from './search'

describe('collectSearchInfo', () => {
  it('collects queries, sources and failure state from search events', () => {
    const events = [
      {
        type: 'call_started' as const,
        step: 0,
        call: { id: 'c1', action: { type: 'search', queries: ['天气'] } },
      },
      {
        type: 'call_completed' as const,
        step: 0,
        call: {
          id: 'c1',
          status: 'completed',
          sources: [
            { type: 'url', url: 'https://a.com', title: 'A' },
            { type: 'url', url: 'https://a.com', title: 'A' },
          ],
        },
      },
    ]
    expect(collectSearchInfo(events)).toEqual({
      active: false,
      queries: ['天气'],
      sources: [{ url: 'https://a.com', title: 'A' }],
      failed: false,
    })
    expect(collectSearchInfo([events[0]]).active).toBe(true)
    expect(
      collectSearchInfo([{ type: 'call_completed', step: 0, call: { id: 'c2', status: 'failed' } }])
        .failed,
    ).toBe(true)
  })
})
