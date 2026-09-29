import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearItensDanfe } from '@/lib/nf/parser-danfe'

const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')

// O total da linha sai arredondado ao centavo e o unitário da nota pode ter mais
// casas (39,805 × 1 = 39,81): a tolerância é meio centavo, não "perto o bastante".
function totalBateComQuantidadeVezesUnitario(itens: ReturnType<typeof parsearItensDanfe>) {
  for (const i of itens) {
    expect(Math.abs(i.quantidade * i.valorUnitario - i.valorTotal)).toBeLessThanOrEqual(0.005 + 1e-9)
  }
}

describe('parsearItensDanfe', () => {
  const itens = parsearItensDanfe(texto)

  it('em toda linha, quantidade × unitário = total', () => {
    totalBateComQuantidadeVezesUnitario(itens)
  })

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

describe('parsearItensDanfe (layout Linx - Ondas)', () => {
  const textoOndas = readFileSync('tests/fixtures/danfe-ondas.txt', 'utf-8')
  const itens = parsearItensDanfe(textoOndas)

  it('encontra todos os 40 itens da nota', () => {
    expect(itens).toHaveLength(40)
  })

  it('calcula a soma dos valores totais corretamente', () => {
    const soma = itens.reduce((s, it) => s + it.valorTotal, 0)
    expect(Number(soma.toFixed(2))).toBe(3288.60)
  })

  it('extrai descrição, tamanho e código dos produtos', () => {
    expect(itens[0].descricao).toBe('BOARDSHORT ULTRALIGHT BASIC PRETO 42')
    expect(itens[0].codigoProduto).toBe('BER10011796200042')
    expect(itens[0].ncm).toBe('62034900')
    expect(itens[0].valorUnitario).toBe(87.15)
    expect(itens[0].valorTotal).toBe(87.15)
    expect(itens[0].quantidade).toBe(1)
  })

  it('trata descrições com quebra de linha', () => {
    const camisa = itens.find((it) => it.codigoProduto === 'CAM031700311100M')
    expect(camisa?.descricao).toBe('CAMISA BOTAO LINHA MANGA CURTA NATURAL M')
  })

  it('trata códigos de produto quebrados na linha seguinte', () => {
    const camisetaGG = itens.find((it) => it.descricao === 'CAMISETA PRETO GG')
    expect(camisetaGG?.codigoProduto).toBe('CAM010222292000GG')
  })

  it('em toda linha, quantidade × unitário = total', () => {
    totalBateComQuantidadeVezesUnitario(itens)
  })

  // Na nota real toda peça tem quantidade 1 e unitário igual ao total, então
  // ler a coluna errada entre as três coladas passava. A variante abaixo é a
  // primeira linha da nota com 3 unidades (base e ICMS recalculados a 12%).
  it('separa total, unitário e quantidade colados quando a quantidade não é 1', () => {
    const real = 'BOARDSHORT ULTRALIGHT BASIC PRETO 42 62034900 6101000 87,15 10,46 12,000087.1587.15000000001.0000PCBER10011796200042 0,00000,000,00'
    const tres = 'BOARDSHORT ULTRALIGHT BASIC PRETO 42 62034900 6101000 261,45 31,37 12,000261.4587.15000000003.0000PCBER10011796200042 0,00000,000,00'
    expect(textoOndas).toContain(real)

    const item = parsearItensDanfe(textoOndas.replace(real, tres))
      .find((it) => it.codigoProduto === 'BER10011796200042')
    expect(item).toMatchObject({ quantidade: 3, valorUnitario: 87.15, valorTotal: 261.45 })
  })
})

