import { describe, it, expect, vi, afterEach } from 'vitest'
import { mesDaUrl } from '@/lib/mes'

describe('mesDaUrl', () => {
  afterEach(() => vi.useRealTimers())

  it('sem parâmetro é o mês corrente da loja', () => {
    vi.setSystemTime(new Date('2026-10-01T02:00:00Z')) // 23:00 de 30/09 na loja
    expect(mesDaUrl(undefined)).toBe('2026-09-01')
  })

  it('aceita o primeiro dia de um mês', () => {
    expect(mesDaUrl('2026-08-01')).toBe('2026-08-01')
  })

  it('recusa o que não é o primeiro dia de um mês válido', () => {
    expect(mesDaUrl('2026-08-15')).toBeNull()
    expect(mesDaUrl('2026-13-01')).toBeNull()
    expect(mesDaUrl('2026-00-01')).toBeNull()
    expect(mesDaUrl('agosto')).toBeNull()
    expect(mesDaUrl('')).toBeNull()
    expect(mesDaUrl(['2026-08-01', '2026-07-01'])).toBeNull()
  })
})
