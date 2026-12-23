import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { renderWithAuth } from '../test/utils'

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('RegisterPage', () => {
  it('shows mismatch error without calling fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderWithAuth(<App />, { route: '/register' })
    await userEvent.type(screen.getByLabelText('用户名'), 'alice')
    await userEvent.type(screen.getByLabelText('密码'), 'secret123')
    await userEvent.type(screen.getByLabelText('确认密码'), 'different1')
    await userEvent.click(screen.getByRole('button', { name: '注册' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('两次输入的密码不一致')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects invalid username client-side', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderWithAuth(<App />, { route: '/register' })
    await userEvent.type(screen.getByLabelText('用户名'), 'bad name')
    await userEvent.type(screen.getByLabelText('密码'), 'secret123')
    await userEvent.type(screen.getByLabelText('确认密码'), 'secret123')
    await userEvent.click(screen.getByRole('button', { name: '注册' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('用户名需为 3-32 位字母、数字或下划线')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects password over 72 bytes', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderWithAuth(<App />, { route: '/register' })
    await userEvent.type(screen.getByLabelText('用户名'), 'alice')
    await userEvent.type(screen.getByLabelText('密码'), '密'.repeat(25))
    await userEvent.type(screen.getByLabelText('确认密码'), '密'.repeat(25))
    await userEvent.click(screen.getByRole('button', { name: '注册' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('密码过长')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('registers and navigates to chat', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/conversations') {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }))
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: 'tok',
            token_type: 'bearer',
            user: { id: 2, username: 'alice' },
          }),
          { status: 201 },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithAuth(<App />, { route: '/register' })
    await userEvent.type(screen.getByLabelText('用户名'), 'alice')
    await userEvent.type(screen.getByLabelText('密码'), 'secret123')
    await userEvent.type(screen.getByLabelText('确认密码'), 'secret123')
    await userEvent.click(screen.getByRole('button', { name: '注册' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/register')
    expect(await screen.findByRole('button', { name: '新建对话' })).toBeInTheDocument()
  })
})
