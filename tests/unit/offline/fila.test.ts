import { describe, it, expect } from 'vitest'
import { classificarErro, ordenarParaEnvio, deveDesistir } from '@/lib/offline/fila'
import { venda } from './_fixtures'

describe('classificarErro', () => {
  it('trata falha de rede como repetir — a internet volta', () => {
    expect(classificarErro(undefined, 'Failed to fetch')).toBe('repetir')
    expect(classificarErro(undefined, 'NetworkError when attempting to fetch resource')).toBe('repetir')
  })

  // Cada navegador escreve a queda de rede de um jeito. Errar a do Safari fazia
  // a venda do iPhone virar conflito e a fila deixar de parar na primeira falha.
  it('reconhece a queda de rede do Safari, do polyfill do fetch e o timeout', () => {
    expect(classificarErro(undefined, 'Load failed')).toBe('repetir')
    expect(classificarErro(undefined, 'Network request failed')).toBe('repetir')
    expect(classificarErro(undefined, 'The operation timed out: timeout')).toBe('repetir')
  })

  it('trata erro de servidor como repetir', () => {
    expect(classificarErro('503', 'Service Unavailable')).toBe('repetir')
    expect(classificarErro('504', 'Gateway Timeout')).toBe('repetir')
    expect(classificarErro('408', 'Request Timeout')).toBe('repetir')
    expect(classificarErro('429', 'Too Many Requests')).toBe('repetir')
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
})
