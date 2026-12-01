import { describe, it, expect } from 'vitest'
import {
  ALIQUOTA_INTERNA_PB,
  antecipacaoIcms,
  arredondarPreco,
  calcularPrecoVenda,
  custoComImposto,
  estimarCustoPorPreco,
  IMPOSTO_ESTIMATIVA,
  MARGEM_ESTIMATIVA,
  impostoDaLinha,
  simularNota,
  type LinhaParaSimular,
} from '@/lib/estoque/preco'

describe('arredondarPreco', () => {
  it('sobe até o próximo múltiplo de 5 descartando os centavos', () => {
    expect(arredondarPreco(119.98)).toBe(120)
  })

  it('mantém o valor quando a parte inteira já é múltiplo de 5', () => {
    expect(arredondarPreco(135.9)).toBe(135)
  })

  it('mantém um valor que já é múltiplo de 5 exato', () => {
    expect(arredondarPreco(205)).toBe(205)
  })

  it('rejeita valor negativo', () => {
    expect(() => arredondarPreco(-1)).toThrow()
  })
})

describe('calcularPrecoVenda', () => {
  it('aplica a margem sobre o custo', () => {
    // 39,81 x 2,2 = 87,582 -> 87 nao e multiplo de 5 -> 90.
    expect(calcularPrecoVenda(39.81, 120)).toBe(90)
  })

  it('sobe até o próximo múltiplo de 5 descartando os centavos', () => {
    expect(calcularPrecoVenda(102.9, 0)).toBe(105)
  })

  it('mantém o valor quando a parte inteira já é múltiplo de 5', () => {
    // Os centavos caem: 135,90 vira 135, nao 140.
    expect(calcularPrecoVenda(135.9, 0)).toBe(135)
  })

  it('descarta os centavos mesmo quando são poucos', () => {
    expect(calcularPrecoVenda(140.1, 0)).toBe(140)
  })

  it('sobe quando a parte inteira passa do múltiplo de 5', () => {
    // 206 nao e multiplo de 5, e 205 ja ficou para tras -> 210.
    expect(calcularPrecoVenda(206.9, 0)).toBe(210)
  })

  it('mantém um valor que já é múltiplo de 5 exato', () => {
    expect(calcularPrecoVenda(205, 0)).toBe(205)
  })

  it('usa o custo com três casas da nota fiscal', () => {
    // 42,655 x 2,2 = 93,841 -> 93 -> 95.
    expect(calcularPrecoVenda(42.655, 120)).toBe(95)
  })

  it('margem zero ainda arredonda o custo', () => {
    expect(calcularPrecoVenda(48.36, 0)).toBe(50)
  })

  it('rejeita custo negativo', () => {
    expect(() => calcularPrecoVenda(-1, 120)).toThrow()
  })

  it('rejeita margem negativa', () => {
    expect(() => calcularPrecoVenda(50, -1)).toThrow()
  })
})

describe('custoComImposto', () => {
  it('soma o percentual de imposto ao custo da nota', () => {
    // Antecipacao de ICMS que a loja paga em guia separada: 48,355 + 5%.
    expect(custoComImposto(48.355, 5)).toBe(50.77)
  })

  it('devolve o custo intacto quando o imposto é zero', () => {
    expect(custoComImposto(48.355, 0)).toBe(48.355)
  })

  it('arredonda o resultado para centavos', () => {
    // 39,81 x 1,07 = 42,5967 -> 42,60.
    expect(custoComImposto(39.81, 7)).toBe(42.6)
  })

  it('rejeita custo negativo', () => {
    expect(() => custoComImposto(-1, 5)).toThrow()
  })

  it('rejeita imposto negativo', () => {
    expect(() => custoComImposto(50, -1)).toThrow()
  })
})

describe('antecipacaoIcms', () => {
  it('completa a carga ate a aliquota interna da Paraiba', () => {
    // Fornecedor no Nordeste recolhe 12% para a origem; faltam 8% para os 20%
    // da PB, e e esse o valor da guia paga na entrada.
    expect(antecipacaoIcms(12)).toBe(8)
  })

  it('acompanha a origem do fornecedor em vez de ser um numero fixo', () => {
    // Sul/Sudeste recolhe 7% (Resolucao do Senado 22/1989) e mercadoria
    // importada recolhe 4% (Resolucao 13/2012). Digitar 8 nesses casos erraria
    // o custo em 5 e 8 pontos.
    expect(antecipacaoIcms(7)).toBe(13)
    expect(antecipacaoIcms(4)).toBe(16)
  })

  it('devolve zero quando a nota ja recolheu a aliquota interna inteira', () => {
    // Compra dentro da Paraiba: nao ha diferenca a antecipar, e zero aqui e
    // resposta, nao ausencia.
    expect(antecipacaoIcms(ALIQUOTA_INTERNA_PB)).toBe(0)
  })

  it('nao chuta quando a nota nao trouxe aliquota', () => {
    expect(antecipacaoIcms(null)).toBeNull()
  })

  it('nao inventa numero para aliquota acima da interna', () => {
    // Diferenca negativa nao existe nesse mecanismo: significa que a leitura
    // nao e de uma compra interestadual comum. Melhor pedir ao usuario do que
    // gravar um custo plausivel e errado.
    expect(antecipacaoIcms(25)).toBeNull()
  })

  it('mantem o resultado em centavos de ponto percentual', () => {
    // 20 - 12.5 e 7.499999999999999 em ponto flutuante binario.
    expect(antecipacaoIcms(12.5)).toBe(7.5)
  })
})

describe('estimarCustoPorPreco', () => {
  it('desfaz o imposto e a margem padrão da loja', () => {
    // 160 / (1,10 x 2,25) = 64,6464...
    expect(estimarCustoPorPreco(160)).toBe(64.646)
  })

  it('usa os padrões da loja quando margem e imposto não vêm', () => {
    expect(estimarCustoPorPreco(160))
      .toBe(estimarCustoPorPreco(160, MARGEM_ESTIMATIVA, IMPOSTO_ESTIMATIVA))
  })

  it('devolve ao preço de etiqueta quando o custo estimado é remarcado', () => {
    // A volta pelo caminho real do cadastro (custo + imposto, depois margem e
    // arredondamento). É o que prende esta função à inversa que ela diz ser:
    // trocar o divisor por uma constante qualquer quebra aqui.
    const custo = estimarCustoPorPreco(160)
    const remarcado = calcularPrecoVenda(
      custoComImposto(custo, IMPOSTO_ESTIMATIVA), MARGEM_ESTIMATIVA,
    )

    expect(remarcado).toBe(160)
  })

  it('não recupera o custo real, porque o arredondamento da etiqueta é perda de informação', () => {
    // Custos diferentes geram a MESMA etiqueta de 160, e a volta só pode
    // devolver um número. O 64,646 é o meio da faixa, não o custo da peça —
    // por isso a coluna custo_estimado existe.
    expect(calcularPrecoVenda(custoComImposto(63.5, 10), 125)).toBe(160)
    expect(calcularPrecoVenda(custoComImposto(65, 10), 125)).toBe(160)
    expect(estimarCustoPorPreco(160)).not.toBe(63.5)
    expect(estimarCustoPorPreco(160)).not.toBe(65)
  })

  it('usa a margem e o imposto informados em vez dos padrões', () => {
    // 200 / (1,05 x 2,00) = 95,238...
    expect(estimarCustoPorPreco(200, 100, 5)).toBe(95.238)
  })

  it('devolve o próprio preço quando não há margem nem imposto', () => {
    expect(estimarCustoPorPreco(89.9, 0, 0)).toBe(89.9)
  })

  it('para em três casas, que é o que custo_medio guarda', () => {
    // 155 / 2,475 = 62,62626...: numeric(10,3) não guarda a quarta casa, e
    // arredondar aqui evita que o banco arredonde por conta própria.
    expect(estimarCustoPorPreco(155)).toBe(62.626)
  })

  it('rejeita preço zero, porque não há custo a deduzir', () => {
    expect(() => estimarCustoPorPreco(0)).toThrow()
  })

  it('rejeita preço negativo', () => {
    expect(() => estimarCustoPorPreco(-1)).toThrow()
  })

  it('rejeita margem negativa', () => {
    expect(() => estimarCustoPorPreco(160, -1)).toThrow()
  })

  it('rejeita imposto negativo', () => {
    expect(() => estimarCustoPorPreco(160, 125, -1)).toThrow()
  })
})

describe('impostoDaLinha', () => {
  it('a nota manda: o imposto digitado não sobrepõe o ICMS que ela traz', () => {
    expect(impostoDaLinha(12, '10')).toBe(8)
  })

  it('sem ICMS na nota e nada digitado, o imposto é desconhecido, não zero', () => {
    expect(impostoDaLinha(null, '')).toBeNull()
  })
})

describe('simularNota', () => {
  const linha = (
    chave: string,
    custo: number,
    quantidade: number,
    icmsPercentual: number | null = 12,
  ): LinhaParaSimular => ({ chave, nome: `Peça ${chave}`, custo, quantidade, icmsPercentual })

  const NOTA = [linha('a', 43.05, 4), linha('b', 51.45, 8), linha('c', 49.55, 3)]

  it('devolve por peça o custo com imposto, o preço de etiqueta e o lucro', () => {
    const { linhas, impostos } = simularNota(NOTA, '130', '')

    expect(linhas.map((l) => [l.comImposto, l.preco, l.lucro])).toEqual([
      [46.49, 110, 63.51],
      [55.57, 130, 74.43],
      [53.51, 125, 71.49],
    ])
    expect(impostos).toEqual([8])
  })

  it('soma a nota inteira multiplicando cada valor pela quantidade', () => {
    expect(simularNota(NOTA, '130', '').total).toEqual({
      quantidade: 15, nota: 732.45, comImposto: 791.05, preco: 1855, lucro: 1063.95,
    })
  })

  it('o lucro da nota inteira não carrega resto de ponto flutuante', () => {
    const total = simularNota([linha('a', 42.73, 1), linha('b', 39.81, 5)], '130', '').total

    expect(total.lucro).toBe(348.9)
  })

  it('linha sem ICMS fica sem preço até o imposto ser digitado, sem virar 0%', () => {
    const semIcms = linha('x', 40, 2, null)

    const antes = simularNota([...NOTA, semIcms], '130', '')
    expect(antes.linhas[3]).toMatchObject({ imposto: null, comImposto: null, preco: null, lucro: null })
    expect(antes.linhas.slice(0, 3).map((l) => l.preco)).toEqual([110, 130, 125])
    expect(antes.total).toEqual({
      quantidade: 17, nota: 812.45, comImposto: null, preco: null, lucro: null,
    })
    expect(antes.impostos).toEqual([8])

    const depois = simularNota([...NOTA, semIcms], '130', '10')
    expect(depois.linhas[3]).toMatchObject({ imposto: 10, comImposto: 44, preco: 105, lucro: 61 })
    expect(depois.total).toEqual({
      quantidade: 17, nota: 812.45, comImposto: 879.05, preco: 2065, lucro: 1185.95,
    })
    expect(depois.impostos).toEqual([8, 10])
  })

  it('markup vazio não calcula preço, mas markup zero calcula', () => {
    const vazio = simularNota([NOTA[0]], '', '')
    expect(vazio.linhas[0]).toMatchObject({ comImposto: 46.49, preco: null, lucro: null })

    const zero = simularNota([NOTA[0]], '0', '')
    expect(zero.linhas[0]).toMatchObject({ comImposto: 46.49, preco: 50, lucro: 3.51 })
  })

  it('aceita o markup digitado com vírgula, com a parte decimal', () => {
    // 160 dá 120 e 160,5 dá 125: um parse que cortasse o decimal ficaria em 120.
    expect(simularNota([NOTA[0]], '160,5', '').linhas[0].preco).toBe(125)
  })

  it('lista cada percentual de imposto uma vez, em ordem crescente', () => {
    const mista = [linha('a', 43.05, 1, 7), linha('b', 51.45, 1, 12), linha('c', 49.55, 1, 7)]

    expect(simularNota(mista, '130', '').impostos).toEqual([8, 13])
  })

  describe('lucroPercentual', () => {
    it('o médio pesa cada peça pela quantidade e o intervalo vai da menor à maior peça', () => {
      // Por peça: 136,6%, 133,9% e 133,6%. A média simples dá 135; pesada pelas
      // quantidades (4, 8 e 3), 1.063,95 sobre 791,05, dá 134.
      expect(simularNota(NOTA, '130', '').lucroPercentual?.sobreCusto).toEqual({
        medio: 134, minimo: 134, maximo: 137,
      })
    })

    it('mostra o mesmo lucro sobre o custo com imposto e sobre o preço de etiqueta', () => {
      // 63,51 de lucro: sobre 46,49 de custo é 137%; sobre os 110 da etiqueta, 58%.
      expect(simularNota([NOTA[0]], '130', '').lucroPercentual).toEqual({
        sobreCusto: { medio: 137, minimo: 137, maximo: 137 },
        sobrePreco: { medio: 58, minimo: 58, maximo: 58 },
      })
    })

    it('sobre o preço, o médio e o intervalo saem de cada peça e da nota inteira', () => {
      // Por peça: 63,51/110 = 57,7%, 74,43/130 = 57,3% e 71,49/125 = 57,2%.
      // Nota inteira: 1.063,95 sobre 1.855 = 57,4%.
      expect(simularNota(NOTA, '130', '').lucroPercentual?.sobrePreco).toEqual({
        medio: 57, minimo: 57, maximo: 58,
      })
    })

    it('sem markup digitado não há percentual', () => {
      expect(simularNota(NOTA, '', '').lucroPercentual).toBeNull()
    })

    it('com uma linha sem custo real, não há percentual de nota incompleta', () => {
      expect(simularNota([...NOTA, linha('x', 40, 2, null)], '130', '').lucroPercentual).toBeNull()
    })

    it('peça de custo zero entra no total mas não vira infinito no intervalo', () => {
      const brinde = linha('x', 0, 1)

      expect(simularNota([NOTA[0], brinde], '130', '').lucroPercentual).toEqual({
        sobreCusto: { medio: 137, minimo: 137, maximo: 137 },
        sobrePreco: { medio: 58, minimo: 58, maximo: 58 },
      })
    })

    it('nota só de peças com custo zero não tem percentual', () => {
      expect(simularNota([linha('x', 0, 2)], '130', '').lucroPercentual).toBeNull()
    })

    it('centavos descartados podem zerar o preço e não há percentual sobre ele', () => {
      // Custo de 0,50 com markup 0: o preço descarta os centavos e fica em 0.
      const centavos = simularNota([linha('x', 0.5, 1)], '0', '')

      expect(centavos.linhas[0].preco).toBe(0)
      expect(centavos.lucroPercentual).toBeNull()
    })
  })
})
