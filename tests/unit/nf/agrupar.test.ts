import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { agruparLinhas } from '@/lib/nf/agrupar'
import { parsearItensDanfe, type ItemNota } from '@/lib/nf/parser-danfe'
import type { TipoComAliases } from '@/lib/nf/interpretar'

const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA'] },
]

const item = (descricao: string, valorUnitario: number): ItemNota => ({
  descricao, quantidade: 1, valorUnitario, valorTotal: valorUnitario,
  codigoProduto: null, ncm: null, codigoBarras: null,
})

describe('agruparLinhas', () => {
  it('junta peças de mesmo tipo, tamanho e preço somando a quantidade', () => {
    // Três camisetas G do mesmo custo: cores diferentes na nota, uma linha de
    // estoque aqui. Esta é a decisão central de todo o sistema.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
      item('CAMISETA SILK LOWKEY BORDO FIGO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(3)
    expect(linhas[0].tamanho).toBe('G')
    // A linha carrega o custo da nota; o preço só existe depois que a tela
    // aplica imposto e margem.
    expect(linhas[0].custoUnitario).toBe(39.805)
  })

  it('separa por tamanho', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO M', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
  })

  it('separa por preço quando o custo difere', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK FLAT AZUL NAVY G', 42.655),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
    expect(linhas.map((l) => l.custoUnitario).sort()).toEqual([39.805, 42.655])
  })

  it('separa custos próximos que arredondariam para o mesmo preço', () => {
    // 39,805 e 39,90 dariam o mesmo preço de venda depois de arredondar, mas
    // são remessas de custo real diferente e não podem se fundir, senão o
    // custo de uma delas some da conferência contra o total da nota.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.9),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
    expect(linhas.map((l) => l.custoUnitario).sort()).toEqual([39.805, 39.9])
  })

  it('guarda as descrições originais que formaram a linha', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS)

    expect(linhas[0].origens).toEqual([
      'CAMISETA SILK LOWKEY PRETO G',
      'CAMISETA SILK LOWKEY BRANCO G',
    ])
  })

  it('agrupa pendências de tamanho separadamente do resto', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SORTIDA', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
    expect(linhas.find((l) => l.tamanho === null)).toBeDefined()
  })

  it('respeita a quantidade da nota, não conta linhas', () => {
    const linhas = agruparLinhas([
      { ...item('CAMISETA BASICA P', 20), quantidade: 12 },
    ], TIPOS)

    expect(linhas[0].quantidade).toBe(12)
  })

  it('junta os códigos de barras dos itens que caem na mesma linha', () => {
    const itens = [
      { descricao: 'BOARDSHORT AZUL 42', quantidade: 1, valorUnitario: 87.15,
        valorTotal: 87.15, codigoProduto: 'A42', ncm: null, codigoBarras: '7891111111118' },
      { descricao: 'BOARDSHORT VERDE 42', quantidade: 2, valorUnitario: 87.15,
        valorTotal: 174.30, codigoProduto: 'V42', ncm: null, codigoBarras: '7892222222225' },
    ]
    const [linha] = agruparLinhas(itens, [])

    expect(linha.quantidade).toBe(3)
    expect(linha.codigosBarras).toEqual(['7891111111118', '7892222222225'])
  })

  it('ignora item sem código de barras sem furar a lista', () => {
    const linhas = agruparLinhas([item('CAMISETA P', 10)], [])
    expect(linhas[0].codigosBarras).toEqual([])
  })

  it('extrai o modelo (sem cor) para a linha agrupada', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS)

    expect(linhas[0].modelo).toBe('SILK LOWKEY')
  })

  it('modelo nulo quando a descrição não deixa nada além do tipo e tamanho', () => {
    const linhas = agruparLinhas([item('CAMISETA PRETO P', 20)], TIPOS)
    expect(linhas[0].modelo).toBeNull()
  })
})

describe('página real da nota, de ponta a ponta', () => {
  const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')
  const linhas = agruparLinhas(parsearItensDanfe(texto), TIPOS)

  it('transforma as 9 linhas da nota em 6 linhas de estoque', () => {
    expect(linhas).toHaveLength(6)
  })

  it('preserva a contagem de peças', () => {
    expect(linhas.reduce((t, l) => t + l.quantidade, 0)).toBe(9)
  })

  it('produz exatamente as linhas esperadas, com o custo da nota', () => {
    const resumo = linhas
      .map((l) => `${l.tamanho} ${l.quantidade}x ${l.custoUnitario}`)
      .sort()

    expect(resumo).toEqual([
      'G 1x 42.655',
      'G 3x 39.805',
      'M 1x 39.805',
      'M 2x 42.655',
      'P 1x 42.655',
      'P 1x 48.355',
    ])
  })
})
