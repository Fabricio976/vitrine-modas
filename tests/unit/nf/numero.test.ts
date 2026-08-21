import { describe, it, expect } from 'vitest'
import { numeroBr } from '@/lib/nf/numero'

describe('numeroBr', () => {
  it('lê valor unitário com três casas', () => {
    expect(numeroBr('39,805')).toBe(39.805)
  })

  it('lê valor com separador de milhar', () => {
    expect(numeroBr('4.070,05')).toBe(4070.05)
  })

  it('lê valor com quatro ou mais dígitos antes da vírgula sem milhar', () => {
    expect(numeroBr('3288,60')).toBe(3288.6)
  })

  it('lê inteiro sem decimais', () => {
    expect(numeroBr('1')).toBe(1)
  })

  it('devolve null para texto que não é número', () => {
    expect(numeroBr('CAMISETA')).toBeNull()
    expect(numeroBr('')).toBeNull()
  })

  it('não confunde ponto decimal inglês com milhar', () => {
    // O DANFE nunca escreve 39.805 querendo dizer 39805 — o separador de
    // milhar sempre vem acompanhado da vírgula decimal.
    expect(numeroBr('39.805')).toBe(39.805)
  })
})
