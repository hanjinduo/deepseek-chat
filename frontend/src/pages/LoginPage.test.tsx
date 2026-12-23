import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { renderWithAuth } from '../test/utils'

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('LoginPage', () => {
  it('submits credentials and navigates to chat on success', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/conversations') {
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }))
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: 'tok',
            token_type: 'bearer',
            user: { id: 1, username: 'alice' },
          }),
          { status: 200 },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithAuth(<App />, { route: '/login' })
    await userEvent.type(screen.getByLabelText('用户名'), 'alice')
    await userEvent.type(screen.getByLabelText('密码'), 'secret123')
    await userEvent.click(screen.getByRole('button', { name: '登录' }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/auth/login',
        expect.objectContaining({ method: 'POST' }),
      ),
    )
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      username: 'alice',
      password: 'secret123',
    })
    expect(await screen.findByRole('button', { name: '新建对话' })).toBeInTheDocument()
  })

  it('shows backend error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ detail: '用户名或密码错误' }), { status: 401 }),
        ),
    )
    renderWithAuth(<App />, { route: '/login' })
    await userEvent.type(screen.getByLabelText('用户名'), 'alice')
    await userEvent.type(screen.getByLabelText('密码'), 'wrongpass')
    await userEvent.click(screen.getByRole('button', { name: '登录' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('用户名或密码错误')
  })
})
