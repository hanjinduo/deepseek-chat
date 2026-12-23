import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SearchSteps from './SearchSteps'

describe('SearchSteps', () => {
  it('shows searching status with queries while active', () => {
    render(
      <SearchSteps
        events={[
          {
            type: 'call_started',
            step: 0,
            call: { id: 'c1', action: { type: 'search', queries: ['天气'] } },
          },
        ]}
      />,
    )
    expect(screen.getByText(/正在搜索：天气/)).toBeInTheDocument()
  })

  it('shows finished count and clickable sources', () => {
    render(
      <SearchSteps
        events={[
          {
            type: 'call_started',
            step: 0,
            call: { id: 'c1', action: { type: 'search', queries: ['天气'] } },
          },
          {
            type: 'call_completed',
            step: 0,
            call: {
              id: 'c1',
              status: 'completed',
              sources: [{ type: 'url', url: 'https://a.com', title: '天气网' }],
            },
          },
        ]}
      />,
    )
    expect(screen.getByText('已搜索 1 个来源')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: '天气网' })
    expect(link).toHaveAttribute('href', 'https://a.com')
  })

  it('shows fallback message when search failed', () => {
    render(
      <SearchSteps
        events={[
          { type: 'call_completed', step: 0, call: { id: 'c1', status: 'failed' } },
        ]}
      />,
    )
    expect(screen.getByText('搜索失败，已基于模型知识回答')).toBeInTheDocument()
  })
})
