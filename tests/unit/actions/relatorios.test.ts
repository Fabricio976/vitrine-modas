import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { resumoDoMes, receitaPorMarca, maisVendidos, estoqueParado, estoqueBaixo, vendasPorDia } from '@/actions/relatorios'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('resumoDoMes', () => {
  it('devolve null quando não há erro mas o mês ainda não tem linha', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: null }) }) as never)
    expect(await resumoDoMes('2026-08-01')).toBeNull()
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(resumoDoMes('2026-08-01')).rejects.toThrow('Não foi possível carregar o resumo do mês.')
  })
})

describe('receitaPorMarca', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(receitaPorMarca('2026-08-01')).rejects.toThrow('Não foi possível carregar a receita por marca.')
  })
})

describe('maisVendidos', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(maisVendidos()).rejects.toThrow('Não foi possível carregar os mais vendidos.')
  })
})

describe('estoqueParado', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(estoqueParado()).rejects.toThrow('Não foi possível carregar o estoque parado.')
  })
})

describe('estoqueBaixo', () => {
  it('devolve os itens abaixo do mínimo quando ambas as queries têm sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'configuracoes'
            ? criarQueryMock({ data: { estoque_minimo: 2 }, error: null })
            : criarQueryMock({ data: [{ marca: 'Maresia', tipo: 'Camiseta', tamanho: 'M', preco_venda: 50, saldo: 1, dias_sem_venda: null }], error: null }),
      }) as never,
    )
    const itens = await estoqueBaixo()
    expect(itens).toHaveLength(1)
  })

  it('lança quando a query de configuracoes falha', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'configuracoes'
            ? criarQueryMock({ data: null, error: { message: 'down' } })
            : criarQueryMock({ data: [], error: null }),
      }) as never,
    )
    await expect(estoqueBaixo()).rejects.toThrow('Não foi possível carregar o estoque baixo.')
  })

  it('lança em vez de usar estoque_minimo=1 default quando single() devolve linha vazia sem erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'configuracoes'
            ? criarQueryMock({ data: null, error: null })
            : criarQueryMock({ data: [], error: null }),
      }) as never,
    )
    await expect(estoqueBaixo()).rejects.toThrow('Não foi possível carregar o estoque baixo.')
  })

  it('lança quando a query de estoque parado falha', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: (tabela: string) =>
          tabela === 'configuracoes'
            ? criarQueryMock({ data: { estoque_minimo: 2 }, error: null })
            : criarQueryMock({ data: null, error: { message: 'down' } }),
      }) as never,
    )
    await expect(estoqueBaixo()).rejects.toThrow('Não foi possível carregar o estoque baixo.')
  })
})

describe('vendasPorDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(vendasPorDia()).rejects.toThrow('Não foi possível carregar as vendas por dia.')
  })
})
