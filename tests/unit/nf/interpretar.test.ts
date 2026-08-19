import { describe, it, expect } from 'vitest'
import { interpretarDescricao, type TipoComAliases } from '@/lib/nf/interpretar'

const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA', 'CAMISA', 'T-SHIRT'] },
  { id: 'tipo-board', nome: 'Boardshort', aliases: ['BOARDSHORT', 'BOARD SHORT', 'BOARD OCEAN'] },
  { id: 'tipo-calca', nome: 'Calça', aliases: ['CALCA', 'JEANS'] },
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
    expect(interpretarDescricao('CAMISA POLO LISTRADA G', TIPOS).tipoId).toBe('tipo-camiseta')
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
