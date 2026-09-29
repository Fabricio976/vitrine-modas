import { describe, it, expect } from 'vitest'
import { agruparEmPecas } from '@/lib/estoque/agrupar-pecas'
import type { LinhaEstoque } from '@/actions/estoque'

const linha = (over: Partial<LinhaEstoque>): LinhaEstoque => ({
  id: crypto.randomUUID(), marca: 'Beach', marcaId: 'm1', tipo: 'Camiseta', tipoId: 't1',
  modelo: null, tamanho: 'M', preco: 95, saldo: 1, pendenteTamanho: false,
  codigos: [], ...over,
})

describe('agruparEmPecas', () => {
  it('junta os tamanhos da mesma marca, tipo e preço numa peça só', () => {
    // A tela do usuário: quatro linhas Camiseta P/M/G/GG a R$95 viram uma.
    const pecas = agruparEmPecas([
      linha({ tamanho: 'P', saldo: 6 }), linha({ tamanho: 'M', saldo: 4 }),
      linha({ tamanho: 'G', saldo: 2 }), linha({ tamanho: 'GG', saldo: 1 }),
    ])

    expect(pecas).toHaveLength(1)
    expect(pecas[0].saldo).toBe(13)
    expect(pecas[0].itens.map((i) => i.tamanho)).toEqual(['P', 'M', 'G', 'GG'])
  })

  it('separa peças de preços diferentes', () => {
    const pecas = agruparEmPecas([
      linha({ tamanho: 'M', preco: 95 }), linha({ tamanho: 'G', preco: 79 }),
    ])
    expect(pecas).toHaveLength(2)
  })

  it('separa marcas e tipos diferentes', () => {
    const pecas = agruparEmPecas([
      linha({ marcaId: 'm1', tipo: 'Camiseta' }),
      linha({ marcaId: 'm2', marca: 'Ondas', tipo: 'Camiseta' }),
      linha({ marcaId: 'm1', tipo: 'Bermuda' }),
    ])
    expect(pecas).toHaveLength(3)
  })

  it('ordena os tamanhos pela grade, não alfabeticamente', () => {
    const pecas = agruparEmPecas([
      linha({ tamanho: 'GG' }), linha({ tamanho: 'P' }), linha({ tamanho: 'M' }),
    ])
    expect(pecas[0].itens.map((i) => i.tamanho)).toEqual(['P', 'M', 'GG'])
  })

  it('mantém o modelo só quando todos os tamanhos concordam', () => {
    const iguais = agruparEmPecas([
      linha({ tamanho: 'P', modelo: 'NAVAJO' }), linha({ tamanho: 'M', modelo: 'NAVAJO' }),
    ])
    expect(iguais[0].modelo).toBe('NAVAJO')

    // Linha de estoque pode conter modelos diferentes (cor e modelo não
    // separam peça): nomear a peça com um deles seria mentira.
    const divergentes = agruparEmPecas([
      linha({ tamanho: 'P', modelo: 'NAVAJO' }), linha({ tamanho: 'M', modelo: 'GREEN SING' }),
    ])
    expect(divergentes[0].modelo).toBeNull()

    const parcial = agruparEmPecas([
      linha({ tamanho: 'P', modelo: 'NAVAJO' }), linha({ tamanho: 'M', modelo: null }),
    ])
    expect(parcial[0].modelo).toBeNull()
  })

  it('junta os códigos de todos os tamanhos, sem repetir', () => {
    const pecas = agruparEmPecas([
      linha({ tamanho: 'P', codigos: ['COD-1'] }),
      linha({ tamanho: 'M', codigos: ['COD-1', 'COD-2'] }),
    ])
    expect(pecas[0].codigos).toEqual(['COD-1', 'COD-2'])
  })

  it('inclui o tamanho pendente na peça', () => {
    const pecas = agruparEmPecas([
      linha({ tamanho: 'M' }), linha({ tamanho: null, pendenteTamanho: true }),
    ])
    expect(pecas).toHaveLength(1)
    expect(pecas[0].itens).toHaveLength(2)
    // pendente vai para o fim da grade
    expect(pecas[0].itens[1].pendenteTamanho).toBe(true)
  })
})
