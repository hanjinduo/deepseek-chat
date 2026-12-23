import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiFetch, getToken, setToken } from './client'

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('apiFetch', () => {
  it('throws ApiError with backend detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: '用户名已存在' }), { status: 409 }),
      ),
    )
    await expect(apiFetch('/api/auth/register', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 409,
      message: '用户名已存在',
    })
  })

  it('clears token and emits auth:expired on 401 for protected endpoints', async () => {
    setToken('abc')
    const listener = vi.fn()
    window.addEventListener('auth:expired', listener)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: '未认证' }), { status: 401 })),
    )
    await expect(apiFetch('/api/conversations')).rejects.toBeInstanceOf(ApiError)
    expect(getToken()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(1)
    window.removeEventListener('auth:expired', listener)
  })

  it('does not clear token on 401 from login', async () => {
    setToken('abc')
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ detail: '用户名或密码错误' }), { status: 401 }),
        ),
    )
    await expect(apiFetch('/api/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 401,
    })
    expect(getToken()).toBe('abc')
  })
})
