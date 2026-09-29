import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarMarcas, listarTipos, criarMarca } from '@/actions/catalogo'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarMarcas', () => {
  it('devolve a lista quando a query tem sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [{ id: '1', nome: 'Maresia' }], error: null }) }) as never,
    )
    expect(await listarMarcas()).toEqual([{ id: '1', nome: 'Maresia' }])
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'connection refused' } }) }) as never,
    )
    await expect(listarMarcas()).rejects.toThrow('Não foi possível carregar as marcas.')
  })
})

describe('listarTipos', () => {
  it('devolve a lista quando a query tem sucesso', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: [{ id: '1', nome: 'Camiseta' }], error: null }) }) as never,
    )
    expect(await listarTipos()).toEqual([{ id: '1', nome: 'Camiseta' }])
  })

  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'timeout' } }) }) as never,
    )
    await expect(listarTipos()).rejects.toThrow('Não foi possível carregar os tipos de peça.')
  })
})

describe('criarMarca', () => {
  it('devolve { erro } amigável quando a checagem de duplicata falha, em vez de lançar', async () => {
    clienteMock.mockResolvedValue(
      criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never,
    )
    const resultado = await criarMarca('Nova Marca')
    expect(resultado).toEqual({ erro: 'Não foi possível verificar marcas existentes.' })
  })

  // A lista de marcas e o insert saem do mesmo `from('marcas')`: a primeira
  // chamada lista, a segunda (se houver) grava.
  function marcasComInsert() {
    const lista = criarQueryMock({ data: [{ id: '1', nome: 'Maresia' }], error: null })
    const insercao = criarQueryMock({ data: { id: '2', nome: 'Maresla' }, error: null })
    const from = vi.fn().mockReturnValueOnce(lista).mockReturnValueOnce(insercao)
    clienteMock.mockResolvedValue(criarClienteMock({ from }) as never)
    return { insercao }
  }

  it('sugere a marca parecida em vez de gravar a nova', async () => {
    const { insercao } = marcasComInsert()

    expect(await criarMarca('Maresla')).toEqual({ sugestao: { id: '1', nome: 'Maresia' } })
    expect(insercao.chamadas).toEqual([])
  })

  it('grava a nova quando a pessoa confirma que não é a parecida', async () => {
    const { insercao } = marcasComInsert()

    expect(await criarMarca('Maresla', true)).toEqual({ marca: { id: '2', nome: 'Maresla' } })
    expect(insercao.chamadas).toContainEqual(['insert', { nome: 'Maresla' }])
  })
})
