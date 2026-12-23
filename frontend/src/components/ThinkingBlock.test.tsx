import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ThinkingBlock from './ThinkingBlock'

describe('ThinkingBlock', () => {
  it('expands while streaming and collapses when finished', async () => {
    const { rerender } = render(<ThinkingBlock content="推理过程" streaming={true} />)
    expect(screen.getByRole('button', { name: /深度思考中/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('推理过程')).toBeVisible()
    rerender(<ThinkingBlock content="推理过程" streaming={false} />)
    expect(screen.getByRole('button', { name: /已深度思考/ })).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(screen.getByRole('button', { name: /已深度思考/ }))
    expect(screen.getByRole('button', { name: /已深度思考/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('推理过程')).toBeVisible()
  })
})
