import { describe, it, expect, vi, beforeEach } from 'vitest'
import { executarLeitura } from '@/lib/assistente/leitura'
import { listarEstoque } from '@/actions/estoque'
import { pesquisarNaWeb } from '@/lib/assistente/busca-web'

vi.mock('@/actions/estoque', () => ({ listarEstoque: vi.fn() }))
vi.mock('@/actions/catalogo', () => ({ listarMarcas: vi.fn(), listarTipos: vi.fn() }))
vi.mock('@/lib/assistente/busca-web', () => ({ pesquisarNaWeb: vi.fn() }))
vi.mock('@/lib/assistente/operacoes', () => ({ listarOperacoesRecentes: vi.fn() }))

const linha = (over = {}) => ({
  id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Shorts', tipoId: 't1', modelo: null,
  tamanho: 'M', preco: 160, saldo: 2, pendenteTamanho: false, codigos: [], ...over,
})

describe('executarLeitura', () => {
  beforeEach(() => {
    vi.mocked(listarEstoque).mockReset()
    vi.mocked(pesquisarNaWeb).mockReset()
  })

  it('filtra por marca e faixa de preço', async () => {
    vi.mocked(listarEstoque).mockResolvedValue([
      linha(), linha({ id: 'i2', preco: 90 }), linha({ id: 'i3', marca: 'Colcci' }),
    ] as never)

    const r = await executarLeitura('buscar_pecas', {
      marca: 'Maresia', precoMin: 150, precoMax: 170,
    }) as { pecas: { itemId: string }[] }

    expect(r.pecas.map((p) => p.itemId)).toEqual(['i1'])
  })

  it('compara marca sem diferenciar acento nem caixa', async () => {
    vi.mocked(listarEstoque).mockResolvedValue([linha({ marca: 'Maresia' })] as never)

    const r = await executarLeitura('buscar_pecas', { marca: 'maresia' }) as {
      pecas: { itemId: string }[]
    }

    expect(r.pecas).toHaveLength(1)
  })

  it('filtra peças sem modelo', async () => {
    vi.mocked(listarEstoque).mockResolvedValue([
      linha({ id: 'i1', modelo: null }), linha({ id: 'i2', modelo: 'canelada' }),
    ] as never)

    const r = await executarLeitura('buscar_pecas', { semModelo: true }) as {
      pecas: { itemId: string }[]
    }

    expect(r.pecas.map((p) => p.itemId)).toEqual(['i1'])
  })

  it('propaga a falha da action em vez de devolver lista vazia', async () => {
    vi.mocked(listarEstoque).mockRejectedValue(new Error('Não foi possível carregar o estoque.'))

    await expect(executarLeitura('buscar_pecas', {}))
      .rejects.toThrow('Não foi possível carregar o estoque.')
  })

  it('delega pesquisar_na_web para o módulo isolado', async () => {
    vi.mocked(pesquisarNaWeb).mockResolvedValue({
      texto: 'entre R$ 150 e R$ 200',
      fontes: [{ titulo: 'Loja X', url: 'https://exemplo.com/a' }],
    })

    const r = await executarLeitura('pesquisar_na_web', { consulta: 'preço boardshort' })

    expect(pesquisarNaWeb).toHaveBeenCalledWith('preço boardshort')
    expect(r).toMatchObject({ texto: 'entre R$ 150 e R$ 200' })
  })

  it('lança em ferramenta desconhecida', async () => {
    await expect(executarLeitura('apagar_tudo', {})).rejects.toThrow(/desconhecida/i)
  })
})
