import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Conversation } from '../api/types'
import Sidebar from './Sidebar'

const convs: Conversation[] = [
  { id: 1, title: '会话一', model: 'deepseek-flash', created_at: '', updated_at: '' },
]

function baseProps() {
  return {
    conversations: convs,
    activeId: 1 as number | null,
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    username: 'alice',
    onLogout: vi.fn(),
  }
}

describe('Sidebar', () => {
  it('selects, creates and deletes conversations', async () => {
    const props = baseProps()
    render(<Sidebar {...props} />)
    await userEvent.click(screen.getByText('会话一'))
    expect(props.onSelect).toHaveBeenCalledWith(1)
    await userEvent.click(screen.getByRole('button', { name: '新建对话' }))
    expect(props.onCreate).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: '删除会话' }))
    expect(props.onDelete).toHaveBeenCalledWith(1)
  })

  it('renames inline with Enter and cancels with Escape', async () => {
    const props = baseProps()
    render(<Sidebar {...props} />)
    await userEvent.click(screen.getByRole('button', { name: '重命名会话' }))
    const input = screen.getByLabelText('会话名称')
    await userEvent.clear(input)
    await userEvent.type(input, '改名字{Enter}')
    expect(props.onRename).toHaveBeenCalledWith(1, '改名字')
    await userEvent.click(screen.getByRole('button', { name: '重命名会话' }))
    await userEvent.type(screen.getByLabelText('会话名称'), '不要保存{Escape}')
    expect(props.onRename).toHaveBeenCalledTimes(1)
  })

  it('shows username and calls logout', async () => {
    const props = baseProps()
    render(<Sidebar {...props} />)
    expect(screen.getByText('alice')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '退出' }))
    expect(props.onLogout).toHaveBeenCalledTimes(1)
  })

  it('does not commit rename while IME is composing', async () => {
    const props = baseProps()
    render(<Sidebar {...props} />)
    await userEvent.click(screen.getByRole('button', { name: '重命名会话' }))
    const input = screen.getByLabelText('会话名称')
    await userEvent.clear(input)
    await userEvent.type(input, '新名字')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true })
    expect(props.onRename).not.toHaveBeenCalled()
  })
})
