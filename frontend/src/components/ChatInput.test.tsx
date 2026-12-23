import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ChatInput from './ChatInput'

function setup(overrides: Record<string, unknown> = {}) {
  const props = {
    onSend: vi.fn(),
    onStop: vi.fn(),
    streaming: false,
    model: 'deepseek-flash' as const,
    onModelChange: vi.fn(),
    thinking: false,
    onThinkingChange: vi.fn(),
    search: false,
    onSearchChange: vi.fn(),
    ...overrides,
  }
  render(<ChatInput {...props} />)
  return props
}

describe('ChatInput', () => {
  it('sends trimmed text on Enter but not on Shift+Enter or blank', async () => {
    const props = setup()
    const box = screen.getByPlaceholderText('给 DeepSeek 发送消息')
    await userEvent.type(box, '   ')
    await userEvent.keyboard('{Enter}')
    expect(props.onSend).not.toHaveBeenCalled()
    await userEvent.type(box, '你好{Shift>}{Enter}{/Shift}')
    expect(props.onSend).not.toHaveBeenCalled()
    await userEvent.type(box, '{Enter}')
    expect(props.onSend).toHaveBeenCalledWith('你好')
    expect((box as HTMLTextAreaElement).value).toBe('')
  })

  it('shows stop button while streaming and disables input', async () => {
    const props = setup({ streaming: true })
    expect(screen.getByPlaceholderText('给 DeepSeek 发送消息')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(props.onStop).toHaveBeenCalledTimes(1)
  })

  it('toggles deep thinking via pill button', async () => {
    const props = setup()
    const button = screen.getByRole('button', { name: '深度思考' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(props.onThinkingChange).toHaveBeenCalledWith(true)
  })

  it('reflects active thinking state', () => {
    setup({ thinking: true })
    expect(screen.getByRole('button', { name: '深度思考' })).toHaveAttribute('aria-pressed', 'true')
  })
})
