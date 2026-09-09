import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarEstoque } from '@/actions/estoque'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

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
})
