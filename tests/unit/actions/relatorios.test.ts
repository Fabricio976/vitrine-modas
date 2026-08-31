import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { resumoDoMes, receitaPorMarca, maisVendidos, estoqueParado, vendasPorDia } from '@/actions/relatorios'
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

  function linha(sobrescrever: Partial<{
    marca: string; tipo: string; tamanho: string | null; preco_venda: number; saldo: number
    dias_sem_venda: number | null; dias_desde_cadastro: number
  }>) {
    return {
      marca: 'Maresia', tipo: 'Camiseta', tamanho: 'M', preco_venda: 50, saldo: 1,
      dias_sem_venda: null, dias_desde_cadastro: 0,
      ...sobrescrever,
    }
  }

  it('peça que nunca vendeu e foi cadastrada há pouco tempo NÃO aparece — é nova, não parada', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [linha({ dias_sem_venda: null, dias_desde_cadastro: 10 })], error: null }) }) as never,
    )
    expect(await estoqueParado()).toHaveLength(0)
  })

  it('peça que nunca vendeu e já tem 30+ dias de cadastro aparece como "nunca vendeu"', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [linha({ dias_sem_venda: null, dias_desde_cadastro: 30 })], error: null }) }) as never,
    )
    const itens = await estoqueParado()
    expect(itens).toHaveLength(1)
    expect(itens[0].diasSemVenda).toBeNull()
  })

  it('peça que já vendeu antes segue a regra de dias sem venda, não a de cadastro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: () => criarQueryMock({
          data: [linha({ dias_sem_venda: 59, dias_desde_cadastro: 400 })],
          error: null,
        }),
      }) as never,
    )
    // Vendeu antes, parou há 59 dias — abaixo do limiar de 60 — fica de fora
    // mesmo com cadastro antigo, porque essa peça já teve saída.
    expect(await estoqueParado()).toHaveLength(0)
  })

  it('peça que vendeu e parou há 60+ dias aparece', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [linha({ dias_sem_venda: 60, dias_desde_cadastro: 400 })], error: null }) }) as never,
    )
    const itens = await estoqueParado()
    expect(itens).toHaveLength(1)
    expect(itens[0].diasSemVenda).toBe(60)
  })

  it('peça com saldo zero nunca aparece, mesmo satisfazendo os outros critérios', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [linha({ saldo: 0, dias_sem_venda: 90, dias_desde_cadastro: 400 })], error: null }) }) as never,
    )
    expect(await estoqueParado()).toHaveLength(0)
  })
})

describe('vendasPorDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(vendasPorDia()).rejects.toThrow('Não foi possível carregar as vendas por dia.')
  })
})
