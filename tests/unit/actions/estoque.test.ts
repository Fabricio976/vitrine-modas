import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarEstoque, lerConfiguracoes } from '@/actions/estoque'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarEstoque', () => {
  it('mapeia a linha quando a query tem sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({
        from: () =>
          criarQueryMock({
            data: [{ id: 'i1', tamanho: 'M', preco_venda: 50, saldo: 3, pendente_tamanho: false, marcas: { id: 'm1', nome: 'Maresia' }, tipos_peca: { nome: 'Camiseta' } }],
            error: null,
          }),
      }) as never,
    )
    const itens = await listarEstoque()
    expect(itens).toEqual([{ id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Camiseta', tamanho: 'M', preco: 50, saldo: 3, pendenteTamanho: false }])
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never,
    )
    await expect(listarEstoque()).rejects.toThrow('Não foi possível carregar o estoque.')
  })
})

describe('lerConfiguracoes', () => {
  it('devolve os valores gravados quando a query tem sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: { margem_padrao: 150, arredondamento: 'centavo_00' }, error: null }) }) as never,
    )
    expect(await lerConfiguracoes()).toEqual({ margemPadrao: 150, arredondamento: 'centavo_00' })
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never,
    )
    await expect(lerConfiguracoes()).rejects.toThrow('Não foi possível carregar as configurações.')
  })

  it('lança em vez de usar margem/arredondamento default quando single() devolve linha vazia sem erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: null }) }) as never,
    )
    await expect(lerConfiguracoes()).rejects.toThrow('Não foi possível carregar as configurações.')
  })
})
