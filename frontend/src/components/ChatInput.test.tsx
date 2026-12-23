import { fireEvent, render, screen } from '@testing-library/react'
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

  it('switches model through the select', async () => {
    const props = setup()
    const select = screen.getByLabelText('模型') as HTMLSelectElement
    expect(select.value).toBe('deepseek-flash')
    await userEvent.selectOptions(select, 'deepseek-v4-pro')
    expect(props.onModelChange).toHaveBeenCalledWith('deepseek-v4-pro')
    expect(screen.getByRole('option', { name: 'DeepSeek-V4.1-Flash' })).toHaveValue('deepseek-flash')
    expect(screen.getByRole('option', { name: 'DeepSeek-V4-Pro' })).toHaveValue('deepseek-v4-pro')
  })

  it('locks model to Flash while web search is enabled', async () => {
    const props = setup({ model: 'deepseek-v4-pro' })
    const button = screen.getByRole('button', { name: '联网搜索' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(button)
    expect(props.onModelChange).toHaveBeenCalledWith('deepseek-flash')
    expect(props.onSearchChange).toHaveBeenCalledWith(true)
  })

  it('disables model select when search is true', () => {
    setup({ search: true })
    expect(screen.getByLabelText('模型')).toBeDisabled()
    expect(screen.getByText('联网搜索仅支持 Flash 模型')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '联网搜索' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('does not submit while IME is composing', async () => {
    const props = setup()
    const box = screen.getByPlaceholderText('给 DeepSeek 发送消息')
    await userEvent.type(box, '你好')
    fireEvent.keyDown(box, { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true })
    expect(props.onSend).not.toHaveBeenCalled()
  })
})
