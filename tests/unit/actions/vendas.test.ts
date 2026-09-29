import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import {
  listarVendasDoDia, listarVendasDoMes, listarRecebimentosDoDia, listarRecebimentosDoMes,
} from '@/actions/vendas'
import { criarQueryMock, criarClienteMock, clienteComQuery } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

const falhaDoSupabase = () =>
  criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never

describe('listarVendasDoDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(falhaDoSupabase())
    await expect(listarVendasDoDia()).rejects.toThrow('Não foi possível carregar as vendas de hoje.')
  })
})

describe('listarVendasDoMes', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(falhaDoSupabase())
    await expect(listarVendasDoMes('2026-08-01')).rejects.toThrow('Não foi possível carregar as vendas do mês.')
  })

  // Regime de caixa: a tela do dia subtrai `fiado` do total, então contar
  // outra forma como fiado some com venda paga de verdade.
  it('no pagamento misto, só a parte fiado sai como fiado', async () => {
    const { cliente, from } = clienteComQuery({
      data: [{
        id: 'v1',
        criado_em: '2026-08-17T01:30:00Z', // 22:30 do dia 16 na loja
        total_liquido: 100,
        desconto_total: 10,
        status: 'concluida',
        venda_pagamentos: [
          { forma: 'avista', valor: 50 }, { forma: 'cartao', valor: 30 }, { forma: 'fiado', valor: 20 },
        ],
        venda_itens: [
          { quantidade: 2, itens_estoque: { tamanho: 'G', marcas: { nome: 'Maresia' }, tipos_peca: { nome: 'Camiseta' } } },
        ],
      }],
      error: null,
    })
    clienteMock.mockResolvedValue(cliente as never)

    expect(await listarVendasDoMes('2026-08-01')).toEqual([{
      id: 'v1', dia: '2026-08-16', hora: '22:30', total: 100, fiado: 20, desconto: 10,
      formasPagamento: ['avista', 'cartao', 'fiado'], status: 'concluida', itens: ['2× Camiseta Maresia G'],
    }])
    expect(from).toHaveBeenCalledWith('vendas')
  })
})

describe('listarRecebimentosDoDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(falhaDoSupabase())
    await expect(listarRecebimentosDoDia()).rejects.toThrow('Não foi possível carregar os fiados recebidos hoje.')
  })
})

describe('listarRecebimentosDoMes', () => {
  it('lança quando o Supabase devolve erro (em vez de "nenhum fiado recebido")', async () => {
    clienteMock.mockResolvedValue(falhaDoSupabase())
    await expect(listarRecebimentosDoMes('2026-08-01')).rejects.toThrow('Não foi possível carregar os fiados recebidos no mês.')
  })

  it('traz o abatimento no dia e na hora da loja', async () => {
    const { cliente, from } = clienteComQuery({
      data: [{ id: 'p1', criado_em: '2026-08-17T01:30:00Z', valor: '30.00', forma: 'pix', clientes: { nome: 'Ana' } }],
      error: null,
    })
    clienteMock.mockResolvedValue(cliente as never)

    expect(await listarRecebimentosDoMes('2026-08-01')).toEqual([
      { id: 'p1', dia: '2026-08-16', hora: '22:30', cliente: 'Ana', valor: 30, forma: 'pix' },
    ])
    expect(from).toHaveBeenCalledWith('pagamentos_fiado')
  })
})
