import { describe, expect, it } from 'vitest'
import { agendaPreview, summaryRoute } from './agenda'

describe('agenda approval', () => {
  const local = {
    backend: 'http',
    model: 'lokal',
    baseUrl: 'http://user:password@localhost:8000/v1',
    apiFlavor: 'openai-compatible'
  } as const
  it('scopes consent to the active provider and model without exposing credentials', () => {
    const route = summaryRoute(local)
    expect(route).toMatch(/^[a-f0-9]{64}$/)
    expect(summaryRoute({ ...local, model: 'annan' })).not.toBe(route)
    expect(summaryRoute({ ...local, baseUrl: 'https://remote.test' })).not.toBe(route)
    expect(summaryRoute({ ...local, apiFlavor: 'anthropic' })).not.toBe(route)
    const agent = { ...local, backend: 'codex' } as const
    expect(summaryRoute(agent)).not.toBe(route)
    expect(summaryRoute(agent)).toBe(summaryRoute({ ...agent, baseUrl: '' }))
    expect(summaryRoute(agent)).not.toBe(summaryRoute({ ...agent, backend: 'claude' }))
  })
  it('removes common contact and join details before bounding the preview', () => {
    const body =
      'Avtal\r\nhttps://exempel.test/join?t=123\nMötes-ID: 123\nLösenord: xyz\nmail@example.org\nBudget'
    const result = agendaPreview(body, 'local')!
    expect(result.text).toBe('Avtal\n\nBudget')
    expect(agendaPreview('  https://example.org  \nPasscode: 1', 'local')).toBeNull()
    expect(agendaPreview('B'.repeat(4100), 'local')?.text).toHaveLength(4000)
    expect(agendaPreview(result.text, 'local')).toEqual(result)
    expect(agendaPreview(body, 'hosted')?.approval).not.toBe(result.approval)
    expect(agendaPreview(body + 'en', 'local')?.approval).not.toBe(result.approval)
  })
})
