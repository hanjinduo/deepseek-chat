import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation } from '../api/types'
import { renderWithAuth } from '../test/utils'
import ChatPage from './ChatPage'

vi.mock('../api/endpoints', () => ({
  authApi: {
    me: vi.fn().mockResolvedValue({ id: 1, username: 'alice' }),
  },
  conversationsApi: {
    list: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
    remove: vi.fn(),
    messages: vi.fn(),
  },
}))

import { conversationsApi } from '../api/endpoints'

const listMock = vi.mocked(conversationsApi.list)
const createMock = vi.mocked(conversationsApi.create)
const renameMock = vi.mocked(conversationsApi.rename)
const removeMock = vi.mocked(conversationsApi.remove)

function conv(id: number, title: string, model = 'deepseek-flash'): Conversation {
  return { id, title, model, created_at: '', updated_at: '' }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('deepseek_chat_token', 'tok')
})

describe('ChatPage conversations', () => {
  it('loads conversations, creates, renames and deletes with confirm', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    createMock.mockResolvedValue(conv(2, '新对话'))
    renameMock.mockResolvedValue(conv(1, '新名字'))
    removeMock.mockResolvedValue(undefined)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: '重命名会话' }))
    const input = screen.getByLabelText('会话名称')
    await userEvent.clear(input)
    await userEvent.type(input, '新名字{Enter}')
    await waitFor(() => expect(renameMock).toHaveBeenCalledWith(1, '新名字'))
    expect((await screen.findAllByText('新名字')).length).toBeGreaterThan(0)

    await userEvent.click(screen.getByRole('button', { name: '新建对话' }))
    expect((await screen.findAllByText('新对话')).length).toBeGreaterThan(0)
    expect(createMock).toHaveBeenCalledWith('deepseek-flash')

    const deleteButtons = screen.getAllByRole('button', { name: '删除会话' })
    await userEvent.click(deleteButtons[0])
    expect(confirmSpy).toHaveBeenCalled()
    await waitFor(() => expect(removeMock).toHaveBeenCalledWith(2))
  })

  it('does not delete when confirm is cancelled', async () => {
    listMock.mockResolvedValue([conv(1, '会话一')])
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    renderWithAuth(<ChatPage />)
    expect((await screen.findAllByText('会话一')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: '删除会话' }))
    expect(confirmSpy).toHaveBeenCalled()
    expect(removeMock).not.toHaveBeenCalled()
    expect(screen.getAllByText('会话一').length).toBeGreaterThan(0)
  })
})
