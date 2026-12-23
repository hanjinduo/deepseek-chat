import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { renderWithAuth } from './test/utils'

beforeEach(() => {
  localStorage.clear()
})

describe('App', () => {
  it('redirects unauthenticated home to login', async () => {
    renderWithAuth(<App />, { route: '/' })
    expect(await screen.findByRole('button', { name: '登录' })).toBeInTheDocument()
  })
})
