import { describe, it, expect } from 'vitest'
import { reaisDePercentual, percentualDeReais, distribuirDesconto, distribuirAcrescimo } from '@/lib/venda/desconto'

describe('reaisDePercentual', () => {
  it('calcula o desconto em reais, arredondado ao centavo', () => {
    expect(reaisDePercentual(305.7, 10)).toBe(30.57)
    expect(reaisDePercentual(189.9, 15)).toBe(28.49) // 28.485 -> 28.49
  })

  it('devolve zero para percentual zero', () => {
    expect(reaisDePercentual(305.7, 0)).toBe(0)
  })

  it('nao passa do subtotal', () => {
    expect(reaisDePercentual(100, 150)).toBe(100)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(reaisDePercentual(0, 10)).toBe(0)
  })
})

describe('percentualDeReais', () => {
  it('calcula o percentual com duas casas', () => {
    expect(percentualDeReais(305.7, 20)).toBe(6.54)
    expect(percentualDeReais(100, 10)).toBe(10)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(percentualDeReais(0, 20)).toBe(0)
  })

  it('nao passa de 100%', () => {
    expect(percentualDeReais(100, 150)).toBe(100)
  })
})

describe('ida e volta', () => {
  it('percentual redondo volta identico — o campo espelho nao pode tremer', () => {
    for (const subtotal of [305.7, 189.9, 87.9, 1284.6]) {
      for (const pct of [5, 10, 15, 20, 50]) {
        const reais = reaisDePercentual(subtotal, pct)
        expect(percentualDeReais(subtotal, reais)).toBeCloseTo(pct, 1)
      }
    }
  })
})

describe('distribuirDesconto', () => {
  function somaDescontoCentavos(linhas: ReturnType<typeof distribuirDesconto>): number {
    return linhas.reduce((acc, l) => acc + Math.round(l.descontoUnitario * 100) * l.quantidade, 0)
  }

  it('nunca deixa o desconto de uma linha ultrapassar o preco do item', () => {
    // Caso do bug real: item barato + item caro no mesmo carrinho, desconto
    // rateado igualmente por unidade estourava o preco do item de R$5.
    const linhas = distribuirDesconto(
      [
        { itemId: 'barato', preco: 5, quantidade: 1 },
        { itemId: 'caro', preco: 100, quantidade: 1 },
      ],
      30,
    )
    for (const l of linhas) {
      expect(l.descontoUnitario).toBeLessThanOrEqual(l.precoUnitario)
    }
    expect(somaDescontoCentavos(linhas)).toBe(3000)
  })

  it('fecha exatamente o total mesmo quando o desconto nao divide a quantidade', () => {
    // Caso do bug real: 3 unidades de R$100 com R$10 de desconto nao divide
    // igualmente (3.333...); a soma final tinha que bater R$10,00 exatos.
    const linhas = distribuirDesconto([{ itemId: 'x', preco: 100, quantidade: 3 }], 10)
    expect(somaDescontoCentavos(linhas)).toBe(1000)
    for (const l of linhas) {
      expect(l.descontoUnitario).toBeLessThanOrEqual(l.precoUnitario)
    }
    expect(linhas.reduce((acc, l) => acc + l.quantidade, 0)).toBe(3)
  })

  it('desconto zero devolve uma linha por item, sem desconto', () => {
    const linhas = distribuirDesconto(
      [
        { itemId: 'a', preco: 50, quantidade: 2 },
        { itemId: 'b', preco: 30, quantidade: 1 },
      ],
      0,
    )
    expect(linhas).toHaveLength(2)
    for (const l of linhas) expect(l.descontoUnitario).toBe(0)
  })

  it('desconto igual ao subtotal zera o preco liquido de cada unidade', () => {
    const linhas = distribuirDesconto([{ itemId: 'x', preco: 40, quantidade: 2 }], 80)
    expect(somaDescontoCentavos(linhas)).toBe(8000)
    for (const l of linhas) expect(l.descontoUnitario).toBe(l.precoUnitario)
  })

  it('nao deixa o desconto passar do subtotal mesmo se pedirem mais', () => {
    const linhas = distribuirDesconto([{ itemId: 'x', preco: 40, quantidade: 2 }], 999)
    expect(somaDescontoCentavos(linhas)).toBe(8000)
  })

  it('preserva a quantidade total por item ao reagrupar unidades', () => {
    const linhas = distribuirDesconto([{ itemId: 'x', preco: 33.33, quantidade: 5 }], 50)
    const totalQtd = linhas.filter((l) => l.itemId === 'x').reduce((acc, l) => acc + l.quantidade, 0)
    expect(totalQtd).toBe(5)
    expect(somaDescontoCentavos(linhas)).toBe(5000)
  })

  it('distribui proporcionalmente ao valor de cada item', () => {
    const linhas = distribuirDesconto(
      [
        { itemId: 'a', preco: 10, quantidade: 1 },
        { itemId: 'b', preco: 90, quantidade: 1 },
      ],
      20,
    )
    const porItem = Object.fromEntries(linhas.map((l) => [l.itemId, l.descontoUnitario]))
    // 'a' vale 10% do carrinho, 'b' vale 90% — o desconto de 20 deve seguir a mesma proporcao.
    expect(porItem.a).toBeCloseTo(2, 1)
    expect(porItem.b).toBeCloseTo(18, 1)
  })

  it('varios casos aleatorios sempre fecham o total exato em centavos', () => {
    const casos = [
      { itens: [{ itemId: 'a', preco: 19.9, quantidade: 7 }], desconto: 15 },
      { itens: [{ itemId: 'a', preco: 15.5, quantidade: 3 }, { itemId: 'b', preco: 8.33, quantidade: 4 }], desconto: 12.34 },
      { itens: [{ itemId: 'a', preco: 199.99, quantidade: 1 }, { itemId: 'b', preco: 0.5, quantidade: 3 }], desconto: 50 },
    ]
    for (const caso of casos) {
      const linhas = distribuirDesconto(caso.itens, caso.desconto)
      expect(somaDescontoCentavos(linhas)).toBe(Math.round(caso.desconto * 100))
      for (const l of linhas) expect(l.descontoUnitario).toBeLessThanOrEqual(l.precoUnitario)
    }
  })
})

describe('distribuirAcrescimo', () => {
  function somaPrecosCentavos(linhas: ReturnType<typeof distribuirAcrescimo>): number {
    return linhas.reduce((acc, l) => acc + Math.round(l.precoUnitario * 100) * l.quantidade, 0)
  }

  it('soma o acrescimo (juros do cartao) ao preco, sem usar desconto_unitario', () => {
    // Ex.: R$119,98 no cartao parcelado vira R$205 — o juro tem que virar
    // preco, porque a venda_itens nao tem coluna de acrescimo separada.
    const linhas = distribuirAcrescimo([{ itemId: 'x', preco: 119.98, quantidade: 1 }], 85.02)
    expect(somaPrecosCentavos(linhas)).toBe(20500)
    for (const l of linhas) expect(l.descontoUnitario).toBe(0)
  })

  it('fecha exatamente o total mesmo quando o acrescimo nao divide a quantidade', () => {
    const linhas = distribuirAcrescimo([{ itemId: 'x', preco: 100, quantidade: 3 }], 10)
    expect(somaPrecosCentavos(linhas)).toBe(31000)
    expect(linhas.reduce((acc, l) => acc + l.quantidade, 0)).toBe(3)
  })

  it('distribui proporcionalmente ao valor de cada item', () => {
    const linhas = distribuirAcrescimo(
      [
        { itemId: 'a', preco: 10, quantidade: 1 },
        { itemId: 'b', preco: 90, quantidade: 1 },
      ],
      20,
    )
    const porItem = Object.fromEntries(linhas.map((l) => [l.itemId, l.precoUnitario]))
    expect(porItem.a).toBeCloseTo(12, 1)
    expect(porItem.b).toBeCloseTo(108, 1)
  })

  it('acrescimo zero devolve o preco original, sem desconto', () => {
    const linhas = distribuirAcrescimo([{ itemId: 'x', preco: 50, quantidade: 2 }], 0)
    expect(linhas).toHaveLength(1)
    expect(linhas[0].precoUnitario).toBe(50)
    expect(linhas[0].descontoUnitario).toBe(0)
  })

  it('acrescimo negativo e tratado como zero', () => {
    const linhas = distribuirAcrescimo([{ itemId: 'x', preco: 50, quantidade: 1 }], -10)
    expect(linhas[0].precoUnitario).toBe(50)
  })
})
