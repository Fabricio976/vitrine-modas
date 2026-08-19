import { describe, it, expect } from 'vitest'
import { emCentavos, validarRateio, type Pagamento } from '@/lib/pagamentos'

const dinheiro = (valor: number): Pagamento => ({ forma: 'dinheiro', valor })
const fiado = (valor: number): Pagamento => ({ forma: 'fiado', valor, clienteId: 'c1' })

describe('emCentavos', () => {
  it('converte reais em centavos inteiros', () => {
    expect(emCentavos(189.9)).toBe(18990)
    expect(emCentavos(0.1)).toBe(10)
  })

  it('arredonda a sujeira de ponto flutuante em vez de truncar', () => {
    // 8.29 * 100 === 828.9999999999999 em IEEE-754; truncar (Math.floor) daria 828.
    expect(emCentavos(8.29)).toBe(829)
  })
})

describe('validarRateio', () => {
  it('aceita um pagamento unico que fecha o total', () => {
    expect(validarRateio(189.9, [dinheiro(189.9)])).toEqual({ ok: true })
  })

  it('aceita dinheiro mais fiado que somam o total', () => {
    expect(validarRateio(189.9, [dinheiro(100), fiado(89.9)])).toEqual({ ok: true })
  })

  it('aceita soma que so fecha em centavos, nao em float', () => {
    // 0.1 + 0.2 === 0.30000000000000004 — comparar floats reprovaria esta venda.
    expect(validarRateio(0.3, [dinheiro(0.1), dinheiro(0.2)])).toEqual({ ok: true })
  })

  it('recusa quando falta dinheiro', () => {
    expect(validarRateio(189.9, [dinheiro(100)])).toEqual({
      ok: false,
      erro: 'Falta R$ 89,90 para fechar a venda.',
    })
  })

  it('recusa quando passa do total', () => {
    expect(validarRateio(100, [dinheiro(60), dinheiro(50)])).toEqual({
      ok: false,
      erro: 'Passou R$ 10,00 do total da venda.',
    })
  })

  it('recusa lista vazia', () => {
    expect(validarRateio(100, [])).toEqual({
      ok: false,
      erro: 'Escolha ao menos uma forma de pagamento.',
    })
  })

  it('recusa valor zero ou negativo', () => {
    expect(validarRateio(100, [dinheiro(100), dinheiro(0)])).toEqual({
      ok: false,
      erro: 'Todo pagamento precisa de um valor maior que zero.',
    })
  })

  it('recusa fiado sem cliente — a divida ficaria sem dono', () => {
    expect(validarRateio(100, [{ forma: 'fiado', valor: 100 }])).toEqual({
      ok: false,
      erro: 'Escolha quem está levando fiado.',
    })
  })

  it('recusa cliente numa forma que nao e fiado', () => {
    expect(validarRateio(100, [{ forma: 'pix', valor: 100, clienteId: 'c1' }])).toEqual({
      ok: false,
      erro: 'Só o fiado fica no nome de alguém.',
    })
  })

  it('recusa dois fiados na mesma venda', () => {
    expect(validarRateio(100, [fiado(50), fiado(50)])).toEqual({
      ok: false,
      erro: 'Uma venda só pode ter um fiado.',
    })
  })
})
