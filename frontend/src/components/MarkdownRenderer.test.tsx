import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MarkdownRenderer from './MarkdownRenderer'

describe('MarkdownRenderer', () => {
  it('renders markdown and escapes raw html', () => {
    const { container } = render(
      <MarkdownRenderer content={'# 标题\n\n- 项\n\n<script>alert(1)</script>\n\n[x](https://a.com)'} />,
    )
    expect(screen.getByRole('heading', { name: '标题' })).toBeInTheDocument()
    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByText(/alert\(1\)/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'x' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
})
