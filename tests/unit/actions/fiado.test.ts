import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarDevedores, extratoDoCliente } from '@/actions/fiado'
import { criarQueryMock, criarClienteMock, clienteComQuery } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarDevedores', () => {
  it('lança quando o Supabase devolve erro (em vez de devolver [])', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(listarDevedores()).rejects.toThrow('Não foi possível carregar quem está devendo.')
  })

  it('pede só quem deve, da dívida mais antiga para a mais nova', async () => {
    const { cliente, from, query } = clienteComQuery({ data: [], error: null })
    clienteMock.mockResolvedValue(cliente as never)

    await listarDevedores()

    expect(from).toHaveBeenCalledWith('vw_saldo_cliente')
    expect(query.chamadas).toContainEqual(['gt', 'saldo', 0])
    expect(query.chamadas).toContainEqual(['order', 'desde', { ascending: true }])
  })
})

describe('extratoDoCliente', () => {
  it('só entra como dívida o fiado deste cliente em venda não estornada', async () => {
    const compras = criarQueryMock({ data: [], error: null })
    const pagamentos = criarQueryMock({ data: [], error: null })
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: (tabela) => (tabela === 'venda_pagamentos' ? compras : pagamentos) }) as never,
    )

    await extratoDoCliente('c1')

    expect(compras.chamadas).toEqual(expect.arrayContaining([
      ['eq', 'cliente_id', 'c1'], ['eq', 'forma', 'fiado'], ['eq', 'vendas.status', 'concluida'],
    ]))
    expect(pagamentos.chamadas).toContainEqual(['eq', 'cliente_id', 'c1'])
  })

  it('lança quando a query de compras falha', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'venda_pagamentos'
            ? criarQueryMock({ data: null, error: { message: 'down' } })
            : criarQueryMock({ data: [], error: null }),
      }) as never,
    )
    await expect(extratoDoCliente('c1')).rejects.toThrow('Não foi possível carregar o extrato do cliente.')
  })

  it('lança quando a query de pagamentos falha', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'pagamentos_fiado'
            ? criarQueryMock({ data: null, error: { message: 'down' } })
            : criarQueryMock({ data: [], error: null }),
      }) as never,
    )
    await expect(extratoDoCliente('c1')).rejects.toThrow('Não foi possível carregar o extrato do cliente.')
  })
})
