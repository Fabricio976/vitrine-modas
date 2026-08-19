import { describe, it, expect } from 'vitest'
import {
  classificarErro, ordenarParaEnvio, deveDesistir,
  type VendaNaFila,
} from '@/lib/offline/fila'

function venda(over: Partial<VendaNaFila> = {}): VendaNaFila {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    criadoEm: '2026-08-17T18:00:00.000Z',
    itens: [{ itemId: 'i1', quantidade: 1, precoUnitario: 100, descontoUnitario: 0 }],
    pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    tentativas: 0,
    ultimoErro: null,
    ...over,
  }
}

describe('classificarErro', () => {
  it('trata falha de rede como repetir — a internet volta', () => {
    expect(classificarErro(undefined, 'Failed to fetch')).toBe('repetir')
    expect(classificarErro(undefined, 'NetworkError when attempting to fetch resource')).toBe('repetir')
  })

  it('trata erro de servidor como repetir', () => {
    expect(classificarErro('503', 'Service Unavailable')).toBe('repetir')
    expect(classificarErro('PGRST301', 'JWT expired')).toBe('repetir')
  })

  it('trata id ja gravado como sucesso, nao como erro', () => {
    // A resposta se perdeu na primeira tentativa; a venda ja esta no banco.
    expect(classificarErro('23505', 'duplicate key value violates unique constraint "vendas_pkey"')).toBe('ja_existe')
  })

  it('trata estoque insuficiente como conflito para pessoa resolver', () => {
    expect(classificarErro('23514', 'new row violates check constraint')).toBe('conflito')
  })

  it('trata item apagado como conflito, nunca como repetir', () => {
    // Repetir para sempre um erro que nunca vai passar e como uma venda some.
    expect(classificarErro('23503', 'violates foreign key constraint')).toBe('conflito')
    expect(classificarErro('P0001', 'item de estoque nao encontrado')).toBe('conflito')
  })

  it('na duvida, conflito — nunca descarta', () => {
    expect(classificarErro('42883', 'function does not exist')).toBe('conflito')
  })
})

describe('ordenarParaEnvio', () => {
  it('envia da mais antiga para a mais nova', () => {
    const nova = venda({ id: 'b', criadoEm: '2026-08-17T19:00:00.000Z' })
    const velha = venda({ id: 'a', criadoEm: '2026-08-17T17:00:00.000Z' })
    expect(ordenarParaEnvio([nova, velha]).map((v) => v.id)).toEqual(['a', 'b'])
  })

  it('a ordem importa: duas vendas da mesma peca tem que baixar na ordem certa', () => {
    const v1 = venda({ id: 'a', criadoEm: '2026-08-17T10:00:00.000Z' })
    const v2 = venda({ id: 'b', criadoEm: '2026-08-17T10:00:01.000Z' })
    const v3 = venda({ id: 'c', criadoEm: '2026-08-17T09:59:00.000Z' })
    expect(ordenarParaEnvio([v2, v1, v3]).map((v) => v.id)).toEqual(['c', 'a', 'b'])
  })

  it('nao altera o array recebido', () => {
    const entrada = [venda({ id: 'b', criadoEm: '2026-08-17T19:00:00.000Z' }), venda({ id: 'a' })]
    const copia = [...entrada]
    ordenarParaEnvio(entrada)
    expect(entrada).toEqual(copia)
  })
})

describe('deveDesistir', () => {
  it('para de tentar sozinho depois de 10 tentativas', () => {
    expect(deveDesistir(venda({ tentativas: 9 }))).toBe(false)
    expect(deveDesistir(venda({ tentativas: 10 }))).toBe(true)
  })

  it('desistir e parar de tentar automatico — a venda continua na fila, visivel', () => {
    // Este teste existe para travar a semantica: `deveDesistir` nunca significa apagar.
    const v = venda({ tentativas: 50 })
    expect(deveDesistir(v)).toBe(true)
    expect(v.itens).toHaveLength(1)
  })
})
