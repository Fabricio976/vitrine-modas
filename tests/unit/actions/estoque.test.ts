import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarEstoque, distribuirTamanhos } from '@/actions/estoque'
import { criarQueryMock, criarClienteMock, clienteComQuery } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarEstoque', () => {
  it('mapeia a linha quando a query tem sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: () =>
          criarQueryMock({
            data: [{ id: 'i1', tamanho: 'M', preco_venda: 50, saldo: 3, pendente_tamanho: false, modelo: 'SILK LOWKEY', marcas: { id: 'm1', nome: 'Maresia' }, tipos_peca: { nome: 'Camiseta' } }],
            error: null,
          }),
      }) as never,
    )
    const itens = await listarEstoque()
    expect(itens).toEqual([{ id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Camiseta', modelo: 'SILK LOWKEY', tamanho: 'M', preco: 50, saldo: 3, pendenteTamanho: false, codigos: [] }])
  })

  it('modelo nulo quando a peça não veio de importação de nota', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: () =>
          criarQueryMock({
            data: [{ id: 'i2', tamanho: 'G', preco_venda: 60, saldo: 1, pendente_tamanho: false, modelo: null, marcas: { id: 'm1', nome: 'Maresia' }, tipos_peca: { nome: 'Camiseta' } }],
            error: null,
          }),
      }) as never,
    )
    const [item] = await listarEstoque()
    expect(item.modelo).toBeNull()
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never,
    )
    await expect(listarEstoque()).rejects.toThrow('Não foi possível carregar o estoque.')
  })

  it('a tela de venda só recebe peça ativa e com saldo', async () => {
    const { cliente, from, query } = clienteComQuery({ data: [], error: null })
    clienteMock.mockResolvedValue(cliente as never)

    await listarEstoque()

    expect(from).toHaveBeenCalledWith('itens_estoque')
    expect(query.chamadas).toContainEqual(['eq', 'ativo', true])
    expect(query.chamadas).toContainEqual(['gt', 'saldo', 0])
  })

  it('a tela de estoque recebe também a linha zerada', async () => {
    const { cliente, query } = clienteComQuery({ data: [], error: null })
    clienteMock.mockResolvedValue(cliente as never)

    await listarEstoque({ incluirZerados: true })

    expect(query.chamadas).toContainEqual(['eq', 'ativo', true])
    expect(query.chamadas).not.toContainEqual(['gt', 'saldo', 0])
  })
})

describe('distribuirTamanhos', () => {
  // Com o erro descartado, banco fora do ar virava "Item não encontrado" — e a
  // pessoa ia procurar uma grade que existe.
  it('falha do banco ao ler a grade não vira "Item não encontrado"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const rpc = vi.fn()
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }), rpc }) as never,
    )

    const r = await distribuirTamanhos('g1', [{ tamanho: 'M', quantidade: 1 }])

    expect(r).toEqual({ erro: 'Não foi possível distribuir os tamanhos.' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('grade que não existe continua dizendo que não achou', async () => {
    const { cliente } = clienteComQuery({ data: null, error: null })
    clienteMock.mockResolvedValue(cliente as never)

    expect(await distribuirTamanhos('g1', [{ tamanho: 'M', quantidade: 1 }])).toEqual({ erro: 'Item não encontrado.' })
  })
})
