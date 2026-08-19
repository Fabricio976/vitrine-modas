import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearItensDanfe } from '@/lib/nf/parser-danfe'

const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')

describe('parsearItensDanfe', () => {
  const itens = parsearItensDanfe(texto)

  it('encontra todos os itens da página', () => {
    expect(itens).toHaveLength(9)
  })

  it('junta a descrição quebrada entre linhas', () => {
    expect(itens[0].descricao).toBe('CAMISETA SILK LOWKEY PRETO M')
    expect(itens[4].descricao).toBe('CAMISETA SILK FLAT PRETO P')
    expect(itens[8].descricao).toBe('CAMISETA SILK SURF REPUBLIC PRETO P')
  })

  it('lê quantidade e valores', () => {
    expect(itens[0].quantidade).toBe(1)
    expect(itens[0].valorUnitario).toBe(39.805)
    expect(itens[0].valorTotal).toBe(39.81)
    expect(itens[8].valorUnitario).toBe(48.355)
  })

  it('separa código do produto e NCM', () => {
    expect(itens[0].codigoProduto).toBe('10003273')
    expect(itens[0].ncm).toBe('61091000')
    expect(itens[8].codigoProduto).toBe('10123598')
  })

  it('descarta a referência do pedido', () => {
    // GEOFV-4078 se repete nas 71 linhas da nota real: é a referência do
    // pedido, não o fabricante e não parte da descrição.
    for (const item of itens) {
      expect(item.descricao).not.toContain('GEOFV')
    }
  })

  it('não trata linhas de cabeçalho como item', () => {
    for (const item of itens) {
      expect(item.descricao).not.toContain('DESCRIÇÃO DO PRODUTO')
      expect(item.descricao).not.toContain('DADOS ADICIONAIS')
    }
  })

  it('devolve lista vazia para texto de layout desconhecido', () => {
    expect(parsearItensDanfe('qualquer coisa\noutra linha')).toEqual([])
  })
})
