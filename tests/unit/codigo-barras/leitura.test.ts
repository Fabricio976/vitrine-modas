import { describe, it, expect } from 'vitest'
import { criarAntiRepeticao } from '@/lib/codigo-barras/leitura'

describe('criarAntiRepeticao', () => {
  it('aceita a primeira leitura de um código', () => {
    const passa = criarAntiRepeticao(1000)
    expect(passa('7891111111118', 0)).toBe(true)
  })

  it('ignora o mesmo código em quadros seguidos', () => {
    const passa = criarAntiRepeticao(1000)
    passa('7891111111118', 0)
    // A etiqueta fica parada na frente da camera por dezenas de quadros; sem
    // isto, uma bipada viraria dezenas de leituras.
    expect(passa('7891111111118', 200)).toBe(false)
    expect(passa('7891111111118', 999)).toBe(false)
  })

  it('aceita o mesmo código de novo depois da janela', () => {
    const passa = criarAntiRepeticao(1000)
    passa('7891111111118', 0)
    // Duas pecas iguais em sequencia sao duas leituras legitimas.
    expect(passa('7891111111118', 1001)).toBe(true)
  })

  it('não deixa um código bloquear outro', () => {
    const passa = criarAntiRepeticao(1000)
    passa('7891111111118', 0)
    expect(passa('7892222222225', 100)).toBe(true)
  })
})
