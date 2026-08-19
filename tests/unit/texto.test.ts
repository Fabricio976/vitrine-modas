import { describe, it, expect } from 'vitest'
import { normalizar, distancia, sugerirParecido } from '@/lib/texto'

describe('normalizar', () => {
  it('remove acentos, caixa e espaços repetidos', () => {
    expect(normalizar('  Camisêta   Silk ')).toBe('CAMISETA SILK')
  })

  it('trata entrada vazia', () => {
    expect(normalizar('')).toBe('')
  })
})

describe('distancia', () => {
  it('é zero para strings iguais', () => {
    expect(distancia('GREENISH', 'GREENISH')).toBe(0)
  })

  it('conta uma letra faltando', () => {
    expect(distancia('GRENISH', 'GREENISH')).toBe(1)
  })

  it('conta troca de letras', () => {
    expect(distancia('MARESIA', 'MAREZIA')).toBe(1)
  })
})

describe('sugerirParecido', () => {
  const marcas = [{ nome: 'Greenish' }, { nome: 'Maresia' }, { nome: 'Hang Loose' }]

  it('sugere a marca certa para um erro de digitação', () => {
    expect(sugerirParecido('grenish', marcas, (m) => m.nome)?.nome).toBe('Greenish')
  })

  it('ignora acento e caixa', () => {
    expect(sugerirParecido('marézia', marcas, (m) => m.nome)?.nome).toBe('Maresia')
  })

  it('não sugere nada para uma marca genuinamente nova', () => {
    expect(sugerirParecido('Colcci', marcas, (m) => m.nome)).toBeNull()
  })

  it('não sugere para entrada exata (não há o que corrigir)', () => {
    expect(sugerirParecido('Greenish', marcas, (m) => m.nome)).toBeNull()
  })

  it('não sugere para entrada curta demais', () => {
    expect(sugerirParecido('ab', marcas, (m) => m.nome)).toBeNull()
  })
})
