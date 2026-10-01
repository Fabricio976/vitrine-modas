import { describe, it, expect } from 'vitest'
import { alternarNoConjunto } from '@/lib/conjunto'

describe('alternarNoConjunto', () => {
  it('põe o valor que não estava', () => {
    expect([...alternarNoConjunto(new Set(['Maresia']), 'Ondas')]).toEqual(['Maresia', 'Ondas'])
  })

  it('tira o valor que já estava', () => {
    expect([...alternarNoConjunto(new Set(['Maresia', 'Ondas']), 'Maresia')]).toEqual(['Ondas'])
  })

  it('devolve outro conjunto e deixa o original intacto, senão o React não re-renderiza', () => {
    const original = new Set(['Maresia'])
    const novo = alternarNoConjunto(original, 'Ondas')
    expect(novo).not.toBe(original)
    expect([...original]).toEqual(['Maresia'])
  })
})
