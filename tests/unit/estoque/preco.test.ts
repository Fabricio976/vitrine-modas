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
