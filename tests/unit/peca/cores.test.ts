import { describe, it, expect } from 'vitest'
import { ehCor, removerCorFinal } from '@/lib/peca/cores'

describe('ehCor', () => {
  it('reconhece cor simples ignorando acento e caixa', () => {
    expect(ehCor('preto')).toBe(true)
    expect(ehCor('MARROM')).toBe(true)
  })

  it('não reconhece uma palavra que não é cor', () => {
    expect(ehCor('SILK')).toBe(false)
  })
})

describe('removerCorFinal', () => {
  it('remove uma cor de uma palavra só no fim', () => {
    expect(removerCorFinal(['SILK', 'LOWKEY', 'PRETO'])).toEqual(['SILK', 'LOWKEY'])
  })

  it('remove uma cor composta de duas palavras no fim', () => {
    expect(removerCorFinal(['SILK', 'FLAT', 'AZUL', 'NAVY'])).toEqual(['SILK', 'FLAT'])
  })

  it('prioriza o par de duas palavras sobre a última palavra sozinha', () => {
    expect(removerCorFinal(['CAMISETA', 'CAFE', 'EXTRAFORTE'])).toEqual(['CAMISETA'])
  })

  it('devolve a lista intacta quando não termina em cor conhecida', () => {
    expect(removerCorFinal(['20', 'OCEAN', 'COLOR'])).toEqual(['20', 'OCEAN', 'COLOR'])
  })

  it('devolve lista vazia intacta', () => {
    expect(removerCorFinal([])).toEqual([])
  })
})
