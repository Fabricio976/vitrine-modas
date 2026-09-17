import { describe, it, expect } from 'vitest'
import { emCentavos, validarRateio, type Pagamento } from '@/lib/venda/pagamentos'

const avista = (valor: number): Pagamento => ({ forma: 'avista', valor })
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
    expect(validarRateio(189.9, [avista(189.9)])).toEqual({ ok: true })
  })

  it('aceita a vista mais fiado que somam o total', () => {
    expect(validarRateio(189.9, [avista(100), fiado(89.9)])).toEqual({ ok: true })
  })

  it('aceita soma que so fecha em centavos, nao em float', () => {
    // 0.1 + 0.2 === 0.30000000000000004 — comparar floats reprovaria esta venda.
    expect(validarRateio(0.3, [avista(0.1), avista(0.2)])).toEqual({ ok: true })
  })

  it('recusa quando falta dinheiro', () => {
    expect(validarRateio(189.9, [avista(100)])).toEqual({
      ok: false,
      erro: 'Falta R$ 89,90 para fechar a venda.',
    })
  })

  it('recusa quando passa do total', () => {
    expect(validarRateio(100, [avista(60), avista(50)])).toEqual({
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
    expect(validarRateio(100, [avista(100), avista(0)])).toEqual({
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
    expect(validarRateio(100, [{ forma: 'avista', valor: 100, clienteId: 'c1' }])).toEqual({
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

  // Desconto de 100%: a peca sai de graca. E a UNICA venda que fecha sem
  // pagamento nenhum, porque `venda_pagamentos.valor` tem check (valor > 0) —
  // "pagou R$ 0" nao e representavel no banco.
  describe('venda de graca (desconto de 100%)', () => {
    it('aceita total zero com lista vazia', () => {
      expect(validarRateio(0, [])).toEqual({ ok: true })
    })

    it('recusa pagamento numa venda de total zero', () => {
      expect(validarRateio(0, [avista(10)])).toEqual({
        ok: false,
        erro: 'Venda de graça não tem forma de pagamento.',
      })
    })

    // Sem a ordem certa das checagens, a lista vazia caía em "Escolha ao menos
    // uma forma de pagamento" e o brinde ficava impossível de fechar na tela.
    it('nao cai na mensagem de lista vazia', () => {
      const r = validarRateio(0, [])
      expect(r.ok ? null : r.erro).not.toBe('Escolha ao menos uma forma de pagamento.')
    })

    it('trata centavo como venda normal, nao como brinde', () => {
      expect(validarRateio(0.01, [])).toEqual({
        ok: false,
        erro: 'Escolha ao menos uma forma de pagamento.',
      })
    })
  })
})
