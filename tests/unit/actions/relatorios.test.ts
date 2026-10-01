import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import {
  resumoDoMes, receitaPorMarca, maisVendidos, estoqueParado, vendasPorDia, pecasVendidasDaMarca,
} from '@/actions/relatorios'
import { criarQueryMock, criarClienteMock, clienteComQuery } from './_supabase-mock'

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

  it('devolve o id da marca, que o fechamento usa para abrir as peças vendidas dela', async () => {
    const { cliente, query } = clienteComQuery({
      data: [{ marca_id: 'marca-1', marca: 'Maresia', receita: 150, pecas: 3 }],
      error: null,
    })
    clienteMock.mockResolvedValue(cliente as never)

    expect(await receitaPorMarca('2026-08-01')).toEqual([{ marcaId: 'marca-1', marca: 'Maresia', receita: 150, pecas: 3 }])
    expect(query.chamadas).toContainEqual(['select', expect.stringMatching(/\bmarca_id\b/)])
  })
})

describe('pecasVendidasDaMarca', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(pecasVendidasDaMarca('2026-08-01', 'marca-1')).rejects.toThrow(
      'Não foi possível carregar as peças vendidas da marca.',
    )
  })

  it('só busca itens de venda concluída, feita no mês pedido, da marca pedida', async () => {
    const { cliente, from, query } = clienteComQuery({ data: [], error: null })
    clienteMock.mockResolvedValue(cliente as never)

    await pecasVendidasDaMarca('2026-08-01', 'marca-1')

    expect(from).toHaveBeenCalledWith('venda_itens')
    expect(query.chamadas).toEqual(expect.arrayContaining([
      ['select', expect.stringMatching(/vendas!inner\(/)],
      ['select', expect.stringMatching(/itens_estoque!inner\(/)],
      ['eq', 'vendas.status', 'concluida'],
      ['gte', 'vendas.criado_em', '2026-08-01T00:00:00-03:00'],
      ['lt', 'vendas.criado_em', '2026-09-01T00:00:00-03:00'],
      ['eq', 'itens_estoque.marca_id', 'marca-1'],
    ]))
  })

  it('cada peça sai com dia e hora da loja, a descrição do histórico e o valor pago, da venda mais recente para a mais antiga', async () => {
    const { cliente } = clienteComQuery({
      data: [
        {
          id: 'vi-1', quantidade: 2, preco_unitario: 50, desconto_unitario: 5,
          vendas: { criado_em: '2026-08-17T01:30:00Z' }, // 22:30 do dia 16 na loja
          itens_estoque: { tamanho: 'G', marcas: { nome: 'Maresia' }, tipos_peca: { nome: 'Camiseta' } },
        },
        {
          id: 'vi-2', quantidade: 1, preco_unitario: 120, desconto_unitario: 0,
          vendas: { criado_em: '2026-08-20T15:00:00Z' },
          itens_estoque: { tamanho: null, marcas: { nome: 'Maresia' }, tipos_peca: { nome: 'Bermuda' } },
        },
      ],
      error: null,
    })
    clienteMock.mockResolvedValue(cliente as never)

    expect(await pecasVendidasDaMarca('2026-08-01', 'marca-1')).toEqual([
      { id: 'vi-2', dia: '2026-08-20', hora: '12:00', descricao: '1× Bermuda Maresia', valor: 120 },
      { id: 'vi-1', dia: '2026-08-16', hora: '22:30', descricao: '2× Camiseta Maresia G', valor: 90 },
    ])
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

  it('ordena do mais encalhado para o menos: "nunca vendeu" primeiro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: () => criarQueryMock({
          data: [
            linha({ marca: 'Setenta', dias_sem_venda: 70, dias_desde_cadastro: 400 }),
            linha({ marca: 'Nunca', dias_sem_venda: null, dias_desde_cadastro: 40 }),
            linha({ marca: 'Noventa', dias_sem_venda: 90, dias_desde_cadastro: 400 }),
          ],
          error: null,
        }),
      }) as never,
    )
    expect((await estoqueParado()).map((i) => i.marca)).toEqual(['Nunca', 'Noventa', 'Setenta'])
  })
})

describe('vendasPorDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(vendasPorDia()).rejects.toThrow('Não foi possível carregar as vendas por dia.')
  })

  it('soma só venda concluída — estornada não entra no gráfico', async () => {
    const { cliente, from, query } = clienteComQuery({ data: [], error: null })
    clienteMock.mockResolvedValue(cliente as never)

    await vendasPorDia()

    expect(from).toHaveBeenCalledWith('vendas')
    expect(query.chamadas).toContainEqual(['eq', 'status', 'concluida'])
  })
})
