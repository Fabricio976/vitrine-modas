import { describe, it, expect } from 'vitest'
import { acharColisao } from '@/lib/estoque/colisao'
import type { LinhaEstoque } from '@/actions/estoque'

const linha = (over: Partial<LinhaEstoque>): LinhaEstoque => ({
  id: 'a', marca: 'Beach', marcaId: 'm1', tipo: 'Camiseta', tipoId: 't1', modelo: null,
  tamanho: 'G', preco: 95, saldo: 1, pendenteTamanho: false, codigos: [], ...over,
})

describe('acharColisao', () => {
  it('acha a peça que já ocupa a combinação', () => {
    const itens = [linha({ id: 'a', preco: 95 }), linha({ id: 'b', preco: 89, saldo: 2 })]
    const achada = acharColisao(itens, { marcaId: 'm1', tipo: 'Camiseta', tamanho: 'G', preco: 89, ignorarId: 'a' })
    expect(achada?.id).toBe('b')
  })

  it('ignora a própria peça', () => {
    const itens = [linha({ id: 'a', preco: 95 })]
    expect(acharColisao(itens, { marcaId: 'm1', tipo: 'Camiseta', tamanho: 'G', preco: 95, ignorarId: 'a' })).toBeNull()
  })

  it('não confunde tamanhos diferentes', () => {
    const itens = [linha({ id: 'b', tamanho: 'M', preco: 89 })]
    expect(acharColisao(itens, { marcaId: 'm1', tipo: 'Camiseta', tamanho: 'G', preco: 89, ignorarId: 'a' })).toBeNull()
  })

  it('trata tamanho pendente (null) como valor próprio', () => {
    const itens = [linha({ id: 'b', tamanho: null, pendenteTamanho: true, preco: 89 })]
    const achada = acharColisao(itens, { marcaId: 'm1', tipo: 'Camiseta', tamanho: null, preco: 89, ignorarId: 'a' })
    expect(achada?.id).toBe('b')
  })
})
