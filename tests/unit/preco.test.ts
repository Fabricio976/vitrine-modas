import { describe, it, expect } from 'vitest'
import { calcularPrecoVenda } from '@/lib/preco'

describe('calcularPrecoVenda', () => {
  it('aplica a margem sem arredondar', () => {
    // 39,81 x 2,2 = 87,582
    expect(calcularPrecoVenda(39.81, 120, 'nenhum')).toBe(87.58)
  })

  it('arredonda para cima terminando em ,90', () => {
    expect(calcularPrecoVenda(39.81, 120, 'centavo_90')).toBe(87.9)
  })

  it('mantém o real quando o resultado já passa de ,90', () => {
    // 40,86 x 2,2 = 89,892 -> 89,90, e nao 90,90.
    expect(calcularPrecoVenda(40.86, 120, 'centavo_90')).toBe(89.9)
  })

  it('sobe um real quando o resultado passa de ,90', () => {
    // 40,87 x 2,2 = 89,914 -> ja passou de ,90 no real 89, entao sobe.
    expect(calcularPrecoVenda(40.87, 120, 'centavo_90')).toBe(90.9)
  })

  it('mantém o valor quando já é exatamente ,90', () => {
    // 40,8636... arredonda para 8990 centavos exatos.
    expect(calcularPrecoVenda(40.8636, 120, 'centavo_90')).toBe(89.9)
  })

  it('arredonda para o inteiro acima', () => {
    expect(calcularPrecoVenda(39.81, 120, 'inteiro')).toBe(88)
  })

  it('usa o custo com três casas da nota fiscal', () => {
    // 42,655 x 2,2 = 93,841
    expect(calcularPrecoVenda(42.655, 120, 'centavo_90')).toBe(93.9)
  })

  it('margem zero devolve o próprio custo', () => {
    expect(calcularPrecoVenda(50, 0, 'nenhum')).toBe(50)
  })

  it('rejeita custo negativo', () => {
    expect(() => calcularPrecoVenda(-1, 120, 'nenhum')).toThrow()
  })

  it('rejeita margem negativa', () => {
    expect(() => calcularPrecoVenda(50, -1, 'nenhum')).toThrow()
  })
})
