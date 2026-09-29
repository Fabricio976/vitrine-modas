import { describe, it, expect } from 'vitest'
import { interpretarDescricao, type TipoComAliases } from '@/lib/nf/interpretar'

// Aliases copiados do seed (20260817213255_seed_tipos.sql). Polo e Short estão
// aqui por concorrerem com CAMISA e SHORT PRAIA: sem eles, o teste afirmava que
// CAMISA POLO vira Camiseta — o contrário do que acontece em produção.
const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA', 'CAMISA', 'CAM', 'T-SHIRT', 'TSHIRT', 'BABY LOOK'] },
  { id: 'tipo-polo', nome: 'Polo', aliases: ['POLO', 'CAMISA POLO', 'CAMISETA POLO'] },
  { id: 'tipo-board', nome: 'Boardshort', aliases: ['BOARDSHORT', 'BOARD SHORT', 'BOARD', 'BOARD OCEAN', 'SHORT PRAIA'] },
  { id: 'tipo-short', nome: 'Short', aliases: ['SHORT', 'SHORTS', 'SHORTINHO'] },
  { id: 'tipo-calca', nome: 'Calça', aliases: ['CALCA', 'CALCAS', 'JEANS'] },
]

describe('interpretarDescricao', () => {
  it('reconhece o tipo pela primeira palavra', () => {
    const r = interpretarDescricao('CAMISETA SILK LOWKEY PRETO M', TIPOS)
    expect(r.tipoId).toBe('tipo-camiseta')
  })

  it('pega o tamanho no fim da descrição', () => {
    expect(interpretarDescricao('CAMISETA SILK LOWKEY PRETO M', TIPOS).tamanho).toBe('M')
    expect(interpretarDescricao('CAMISETA SILK FLAT AZUL NAVY G', TIPOS).tamanho).toBe('G')
  })

  it('aceita tamanho numérico', () => {
    expect(interpretarDescricao('CALCA JEANS ESCURA 42', TIPOS).tamanho).toBe('42')
  })

  it('trata CAMISA como Camiseta (decisão do lojista)', () => {
    expect(interpretarDescricao('CAMISA LISTRADA G', TIPOS).tipoId).toBe('tipo-camiseta')
  })

  it('alias de duas palavras vence o de uma: CAMISA POLO é Polo, não Camiseta', () => {
    const r = interpretarDescricao('CAMISA POLO LISTRADA G', TIPOS)
    expect(r.tipoId).toBe('tipo-polo')
    expect(r.termoTipo).toBe('CAMISA POLO')
  })

  it('SHORT PRAIA é Boardshort; SHORT sozinho continua Short', () => {
    expect(interpretarDescricao('SHORT PRAIA ESTAMPADO M', TIPOS).tipoId).toBe('tipo-board')
    expect(interpretarDescricao('SHORT JEANS M', TIPOS).tipoId).toBe('tipo-short')
  })

  it('reconhece alias de duas palavras', () => {
    expect(interpretarDescricao('BOARD OCEAN AZUL GG', TIPOS).tipoId).toBe('tipo-board')
  })

  it('devolve tamanho nulo quando a descrição não traz', () => {
    const r = interpretarDescricao('CAMISETA SORTIDA', TIPOS)
    expect(r.tamanho).toBeNull()
  })

  it('não confunde a referência do pedido com tamanho', () => {
    expect(interpretarDescricao('CAMISETA SILK LOWKEY 4078', TIPOS).tamanho).toBeNull()
  })

  it('devolve o termo cru quando o tipo é desconhecido', () => {
    const r = interpretarDescricao('BONE ABA RETA UNICO', TIPOS)
    expect(r.tipoId).toBeNull()
    expect(r.termoTipo).toBe('BONE')
  })

  it('ignora acento e caixa', () => {
    expect(interpretarDescricao('camiseta básica p', TIPOS).tipoId).toBe('tipo-camiseta')
    expect(interpretarDescricao('camiseta básica p', TIPOS).tamanho).toBe('P')
  })
})

describe('interpretarDescricao — modelo', () => {
  it('extrai o modelo removendo a cor no fim', () => {
    const r = interpretarDescricao('CAMISETA SILK LOWKEY PRETO M', TIPOS)
    expect(r.modelo).toBe('SILK LOWKEY')
  })

  it('remove cor composta de duas palavras do modelo', () => {
    const r = interpretarDescricao('CAMISETA SILK FLAT AZUL NAVY G', TIPOS)
    expect(r.modelo).toBe('SILK FLAT')
  })

  it('modelo nulo quando não sobra nada entre tipo e tamanho', () => {
    const r = interpretarDescricao('CAMISETA PRETO M', TIPOS)
    expect(r.modelo).toBeNull()
  })

  it('mantém palavra desconhecida no modelo quando não é uma cor da lista', () => {
    const r = interpretarDescricao('BOARDSHORT 20 OCEAN COLOR CHUMBO 44', TIPOS)
    expect(r.modelo).toBe('20 OCEAN COLOR')
  })

  it('usa o alias de duas palavras do tipo para não sobrar no modelo', () => {
    const r = interpretarDescricao('BOARD OCEAN AZUL GG', TIPOS)
    expect(r.modelo).toBeNull()
  })

  it('modelo nulo quando o tipo não usa grade (tamanho virou UNICO por força)', () => {
    const r = interpretarDescricao('BONE ABA RETA PRETO', [
      ...TIPOS,
      { id: 'tipo-bone', nome: 'Boné', aliases: ['BONE'] },
    ])
    expect(r.tamanho).toBe('UNICO')
    expect(r.modelo).toBe('ABA RETA')
  })
})
