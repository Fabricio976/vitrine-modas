import { describe, it, expect, vi } from 'vitest'
import { executarLeitura } from '@/lib/assistente/leitura'
import { fonteFalsa } from './fonte-falsa'
import type { LinhaEstoque } from '@/lib/estoque/tipos'

const linha = (over: Partial<LinhaEstoque> = {}): LinhaEstoque => ({
  id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Shorts', tipoId: 't1', modelo: null,
  tamanho: 'M', preco: 160, saldo: 2, pendenteTamanho: false, codigos: [], ...over,
})

/** Atalho: a maioria dos casos só precisa dizer qual estoque existe. */
const comEstoque = (itens: LinhaEstoque[]) =>
  fonteFalsa({ listarEstoque: vi.fn().mockResolvedValue(itens) })

describe('executarLeitura', () => {
  it('filtra por marca e faixa de preço', async () => {
    const dados = comEstoque([
      linha(), linha({ id: 'i2', preco: 90 }), linha({ id: 'i3', marca: 'Colcci' }),
    ])

    const r = await executarLeitura('buscar_pecas', {
      marca: 'Maresia', precoMin: 150, precoMax: 170,
    }, dados) as { pecas: { itemId: string }[] }

    expect(r.pecas.map((p) => p.itemId)).toEqual(['i1'])
  })

  it('compara marca sem diferenciar acento nem caixa', async () => {
    const dados = comEstoque([linha({ marca: 'Maresia' })])

    const r = await executarLeitura('buscar_pecas', { marca: 'maresia' }, dados) as {
      pecas: { itemId: string }[]
    }

    expect(r.pecas).toHaveLength(1)
  })

  it('filtra peças sem modelo', async () => {
    const dados = comEstoque([
      linha({ id: 'i1', modelo: null }), linha({ id: 'i2', modelo: 'canelada' }),
    ])

    const r = await executarLeitura('buscar_pecas', { semModelo: true }, dados) as {
      pecas: { itemId: string }[]
    }

    expect(r.pecas.map((p) => p.itemId)).toEqual(['i1'])
  })

  it('propaga a falha da fonte em vez de devolver lista vazia', async () => {
    const dados = fonteFalsa({
      listarEstoque: vi.fn().mockRejectedValue(new Error('Não foi possível carregar o estoque.')),
    })

    await expect(executarLeitura('buscar_pecas', {}, dados))
      .rejects.toThrow('Não foi possível carregar o estoque.')
  })

  it('delega pesquisar_na_web para a fonte', async () => {
    const pesquisarNaWeb = vi.fn().mockResolvedValue({
      texto: 'entre R$ 150 e R$ 200',
      fontes: [{ titulo: 'Loja X', url: 'https://exemplo.com/a' }],
    })

    const r = await executarLeitura(
      'pesquisar_na_web', { consulta: 'preço boardshort' }, fonteFalsa({ pesquisarNaWeb }),
    )

    expect(pesquisarNaWeb).toHaveBeenCalledWith('preço boardshort')
    expect(r).toMatchObject({ texto: 'entre R$ 150 e R$ 200' })
  })

  it('lança em ferramenta desconhecida', async () => {
    await expect(executarLeitura('apagar_tudo', {}, fonteFalsa()))
      .rejects.toThrow(/desconhecida/i)
  })

  it('não consulta nada que a ferramenta pedida não precise', async () => {
    // A fonte falsa lança em tudo que o teste não declarou: se `buscar_pecas`
    // um dia passar a ler marcas ou a web sem necessidade, este caso quebra.
    const dados = comEstoque([linha()])

    await expect(executarLeitura('buscar_pecas', {}, dados)).resolves.toBeDefined()
  })
})
