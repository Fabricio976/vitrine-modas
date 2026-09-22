import { describe, it, expect } from 'vitest'
import { compararTamanhos, ehTamanho, tipoUsaTamanhoLivre } from '@/lib/peca/tamanhos'

describe('ehTamanho', () => {
  it('aceita tamanhos em letra', () => {
    expect(ehTamanho('P')).toBe(true)
    expect(ehTamanho('gg')).toBe(true)
    expect(ehTamanho('Único')).toBe(true)
  })

  it('aceita tamanhos numéricos de vestuário', () => {
    expect(ehTamanho('38')).toBe(true)
    expect(ehTamanho('42')).toBe(true)
  })

  it('recusa números fora da faixa de vestuário', () => {
    // 4078 é a referência GEOFV-4078 impressa em toda linha da nota da Maresia.
    expect(ehTamanho('4078')).toBe(false)
    expect(ehTamanho('0')).toBe(false)
  })

  it('recusa palavras comuns', () => {
    expect(ehTamanho('PRETO')).toBe(false)
  })
})

describe('tipoUsaTamanhoLivre', () => {
  it('reconhece short e sunga, sem depender de caixa ou acento', () => {
    expect(tipoUsaTamanhoLivre('Short')).toBe(true)
    expect(tipoUsaTamanhoLivre('SUNGA')).toBe(true)
    expect(tipoUsaTamanhoLivre('sunga')).toBe(true)
  })

  // "short" em qualquer posição do nome conta, não só o tipo exato "Short":
  // boardshort e workshort são short de praia e vêm na mesma numeração
  // (38/40/42). Mudança deliberada do commit a699215, que tirou 'SHORT' da
  // lista de nomes exatos e passou a procurar o pedaço dentro do nome.
  it('reconhece short no meio do nome, não só o tipo exato', () => {
    expect(tipoUsaTamanhoLivre('Boardshort')).toBe(true)
    expect(tipoUsaTamanhoLivre('workshort')).toBe(true)
    expect(tipoUsaTamanhoLivre('Shorts')).toBe(true)
  })

  it('recusa qualquer outro tipo, que usa a grade de letras', () => {
    expect(tipoUsaTamanhoLivre('Camiseta')).toBe(false)
    expect(tipoUsaTamanhoLivre('Vestido')).toBe(false)
    expect(tipoUsaTamanhoLivre('Regata')).toBe(false)
  })

  it('bermuda usa numeração, como short e sunga', () => {
    expect(tipoUsaTamanhoLivre('Bermuda')).toBe(true)
    expect(tipoUsaTamanhoLivre('BERMUDAS')).toBe(false) // o alias plural é do catálogo, não daqui
    expect(tipoUsaTamanhoLivre('Camiseta')).toBe(false)
  })
})

// Testado como comparador em `.sort()` porque é assim que o app usa: agrupar
// peças ordena os tamanhos de cada peça com ele (agrupar-pecas.ts).
describe('compararTamanhos', () => {
  const ordenar = (tamanhos: (string | null)[]) => [...tamanhos].sort(compararTamanhos)

  it('ordena letras pela grade, não pelo alfabeto', () => {
    expect(ordenar(['G', 'PP', 'M', 'GG', 'P'])).toEqual(['PP', 'P', 'M', 'G', 'GG'])
  })

  it('coloca números em ordem numérica depois das letras', () => {
    expect(ordenar(['40', 'M', '38'])).toEqual(['M', '38', '40'])
  })

  it('joga tamanho pendente (null) para o fim', () => {
    expect(ordenar(['M', null, 'P'])).toEqual(['P', 'M', null])
  })
})
