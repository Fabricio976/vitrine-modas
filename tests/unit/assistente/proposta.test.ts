import { describe, it, expect } from 'vitest'
import {
  montarPropostaCustoEstimado, montarPropostaEdicao, montarPropostaSaldo,
} from '@/lib/assistente/proposta'
import type { LinhaEstoque, PecaSemCusto } from '@/actions/estoque'

const linha = (over: Partial<LinhaEstoque> = {}): LinhaEstoque => ({
  id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Shorts', tipoId: 't1', modelo: null,
  tamanho: 'M', preco: 160, saldo: 2, pendenteTamanho: false, codigos: [], ...over,
})

describe('montarPropostaEdicao', () => {
  it('descreve a mudança campo a campo', () => {
    const p = montarPropostaEdicao({
      itens: [linha()],
      todosOsItens: [linha()],
      alvo: { tipoId: 't2', tipoNome: 'Boardshorts' },
    })

    expect(p.acao).toBe('editar_cadastro')
    expect(p.reversivel).toBe(true)
    expect(p.itens).toHaveLength(1)
    expect(p.itens[0]).toMatchObject({
      itemId: 'i1', campo: 'tipo', de: 'Shorts', para: 'Boardshorts', fundeCom: null,
    })
  })

  it('leva o estado visto no payload, para o servidor detectar conflito', () => {
    const p = montarPropostaEdicao({
      itens: [linha()],
      todosOsItens: [linha()],
      alvo: { preco: 189.9 },
    })

    expect(p.payload[0]).toEqual({
      itemId: 'i1',
      marcaId: 'm1', tipoId: 't1', preco: 189.9,
      marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 160,
    })
  })

  it('gera um item de proposta por campo alterado', () => {
    const p = montarPropostaEdicao({
      itens: [linha()],
      todosOsItens: [linha()],
      alvo: { tipoId: 't2', tipoNome: 'Boardshorts', preco: 189.9 },
    })

    expect(p.itens.map((i) => i.campo)).toEqual(['tipo', 'preço'])
    expect(p.itens[1]).toMatchObject({ de: '160,00', para: '189,90' })
  })

  // A peça que já ocupa a combinação alvo some na fusão. O usuário precisa ver
  // isso ANTES de aplicar, porque não há desfazer depois.
  it('avisa quando a mudança vai fundir com outra peça, e marca a proposta como irreversível', () => {
    const alvo = linha({ id: 'i1' })
    const ocupante = linha({ id: 'i2', tipo: 'Boardshorts', tipoId: 't2' })

    const p = montarPropostaEdicao({
      itens: [alvo],
      todosOsItens: [alvo, ocupante],
      alvo: { tipoId: 't2', tipoNome: 'Boardshorts' },
    })

    expect(p.itens[0].fundeCom).toContain('Boardshorts')
    expect(p.reversivel).toBe(false)
  })

  it('não gera item nem payload quando nada muda', () => {
    const p = montarPropostaEdicao({
      itens: [linha()],
      todosOsItens: [linha()],
      alvo: { tipoId: 't1', tipoNome: 'Shorts' },
    })

    expect(p.itens).toHaveLength(0)
    expect(p.payload).toHaveLength(0)
  })

  it('descreve a peça com marca, tipo, tamanho e preço', () => {
    const p = montarPropostaEdicao({
      itens: [linha()],
      todosOsItens: [linha()],
      alvo: { preco: 99 },
    })

    expect(p.itens[0].descricao).toBe('Maresia · Shorts · M · R$ 160,00')
  })
})

describe('montarPropostaSaldo', () => {
  it('leva o saldo visto no payload', () => {
    const p = montarPropostaSaldo({ itens: [linha({ saldo: 5 })], novoSaldo: 8 })

    expect(p.acao).toBe('ajustar_saldo')
    expect(p.itens[0]).toMatchObject({ campo: 'saldo', de: '5', para: '8' })
    expect(p.payload[0]).toEqual({ itemId: 'i1', novoSaldo: 8, saldoVisto: 5 })
  })

  it('ignora item cujo saldo já é o desejado', () => {
    const p = montarPropostaSaldo({ itens: [linha({ saldo: 8 })], novoSaldo: 8 })
    expect(p.itens).toHaveLength(0)
  })
})

const semCusto = (over: Partial<PecaSemCusto> = {}): PecaSemCusto => ({
  itemId: 'i1', marca: 'Maresia', tipo: 'Shorts', tamanho: 'M', preco: 160, saldo: 2,
  ...over,
})

describe('montarPropostaCustoEstimado', () => {
  it('calcula o custo a partir do preço lido do banco', () => {
    // O número do payload é o que vai para itens_estoque.custo_medio. Ele sai
    // daqui e não do modelo de propósito: 160 / (1,10 x 2,25) = 64,646.
    const p = montarPropostaCustoEstimado({ itens: [semCusto()] })

    expect(p.acao).toBe('estimar_custo')
    expect(p.reversivel).toBe(true)
    expect(p.payload).toEqual([{ itemId: 'i1', custo: 64.646 }])
  })

  it('mostra na tela que o custo é estimado, não medido', () => {
    const p = montarPropostaCustoEstimado({ itens: [semCusto()] })

    expect(p.itens[0]).toMatchObject({
      itemId: 'i1',
      descricao: 'Maresia · Shorts · M · R$ 160,00',
      campo: 'custo',
      de: 'sem custo',
      para: 'R$ 64,65 (estimado)',
      fundeCom: null,
    })
  })

  it('usa a margem e o imposto informados pela pessoa', () => {
    // 200 / (1,05 x 2,00) = 95,238.
    const p = montarPropostaCustoEstimado({
      itens: [semCusto({ preco: 200 })], margem: 100, imposto: 5,
    })

    expect(p.payload).toEqual([{ itemId: 'i1', custo: 95.238 }])
    expect(p.resumo).toBe('1 peça: custo estimado pelo preço (margem 100%, imposto 5%)')
  })

  it('cai nos padrões da loja quando a pessoa não diz os números', () => {
    const p = montarPropostaCustoEstimado({ itens: [semCusto()] })
    expect(p.resumo).toBe('1 peça: custo estimado pelo preço (margem 125%, imposto 10%)')
  })

  it('gera uma linha por peça e conta todas no resumo', () => {
    const p = montarPropostaCustoEstimado({
      itens: [semCusto(), semCusto({ itemId: 'i2', preco: 45 })],
    })

    expect(p.itens.map((i) => i.itemId)).toEqual(['i1', 'i2'])
    expect(p.payload).toEqual([
      { itemId: 'i1', custo: 64.646 }, { itemId: 'i2', custo: 18.182 },
    ])
    expect(p.resumo).toBe('2 peças: custo estimado pelo preço (margem 125%, imposto 10%)')
  })

  it('descreve peça sem tamanho sem deixar buraco na linha', () => {
    const p = montarPropostaCustoEstimado({ itens: [semCusto({ tamanho: null })] })
    expect(p.itens[0].descricao).toBe('Maresia · Shorts · sem tamanho · R$ 160,00')
  })

  it('não traz fonte da web: a estimativa sai do preço da loja', () => {
    const p = montarPropostaCustoEstimado({ itens: [semCusto()] })
    expect(p.fonteWeb).toBeNull()
  })
})
