import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarDevedores, extratoDoCliente } from '@/actions/fiado'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarDevedores', () => {
  it('lança quando o Supabase devolve erro (em vez de devolver [])', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(listarDevedores()).rejects.toThrow('Não foi possível carregar quem está devendo.')
  })
})

describe('extratoDoCliente', () => {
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
