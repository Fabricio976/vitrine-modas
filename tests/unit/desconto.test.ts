import { describe, it, expect } from 'vitest'
import { reaisDePercentual, percentualDeReais } from '@/lib/desconto'

describe('reaisDePercentual', () => {
  it('calcula o desconto em reais, arredondado ao centavo', () => {
    expect(reaisDePercentual(305.7, 10)).toBe(30.57)
    expect(reaisDePercentual(189.9, 15)).toBe(28.49) // 28.485 -> 28.49
  })

  it('devolve zero para percentual zero', () => {
    expect(reaisDePercentual(305.7, 0)).toBe(0)
  })

  it('nao passa do subtotal', () => {
    expect(reaisDePercentual(100, 150)).toBe(100)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(reaisDePercentual(0, 10)).toBe(0)
  })
})

describe('percentualDeReais', () => {
  it('calcula o percentual com duas casas', () => {
    expect(percentualDeReais(305.7, 20)).toBe(6.54)
    expect(percentualDeReais(100, 10)).toBe(10)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(percentualDeReais(0, 20)).toBe(0)
  })

  it('nao passa de 100%', () => {
    expect(percentualDeReais(100, 150)).toBe(100)
  })
})

describe('ida e volta', () => {
  it('percentual redondo volta identico — o campo espelho nao pode tremer', () => {
    for (const subtotal of [305.7, 189.9, 87.9, 1284.6]) {
      for (const pct of [5, 10, 15, 20, 50]) {
        const reais = reaisDePercentual(subtotal, pct)
        expect(percentualDeReais(subtotal, reais)).toBeCloseTo(pct, 1)
      }
    }
  })
})
