/**
 * Custo real da peça: o valor da nota mais o imposto que a loja paga por fora.
 *
 * O caso concreto é a antecipação do ICMS. Numa compra interestadual o estado
 * de destino cobra, na entrada da mercadoria, a diferença entre a alíquota
 * interna dele e a interestadual — em guia separada (DAR/GNRE), que não aparece
 * em lugar nenhum da nota do fornecedor. Para quem está no Simples Nacional
 * esse valor não é creditável: é custo definitivo da mercadoria.
 *
 * O percentual é digitado por nota em vez de calculado a partir da UF do
 * emitente porque a alíquota depende de NCM, regime e legislação estadual, que
 * mudam — quem sabe o número certo é a contabilidade quando a guia chega.
 */
export function custoComImposto(custo: number, impostoPercentual: number): number {
  if (custo < 0) throw new Error('Custo não pode ser negativo.')
  if (impostoPercentual < 0) throw new Error('Imposto não pode ser negativo.')

  if (impostoPercentual === 0) return custo

  return Math.round(custo * 100 * (1 + impostoPercentual / 100)) / 100
}

/**
 * Arredonda um preço para o múltiplo de 5 mais próximo por cima, descartando
 * os centavos: 102,90 vira 105 e 206,90 vira 210, mas 135,90 vira 135 —
 * quando a parte inteira já é múltiplo de 5, os centavos simplesmente caem.
 * É a regra de etiqueta da loja: preço fechado, sem centavo.
 *
 * Vale tanto para preço calculado quanto para preço digitado à mão: a
 * etiqueta fechada não é um efeito colateral do cálculo, é regra do negócio.
 */
export function arredondarPreco(valor: number): number {
  if (valor < 0) throw new Error('Valor não pode ser negativo.')

  const reais = Math.floor(valor)
  return Math.ceil(reais / 5) * 5
}

/**
 * Preço de venda a partir do custo mais a margem, arredondado para múltiplo de 5.
 *
 * O cálculo da margem é feito em centavos (inteiros) para manter ponto
 * flutuante binário fora do resultado: 39.81 * 2.2 é 87.58200000000001 em
 * IEEE-754, e um preço que o cliente vê não pode depender disso.
 */
export function calcularPrecoVenda(custo: number, margemPercentual: number): number {
  if (custo < 0) throw new Error('Custo não pode ser negativo.')
  if (margemPercentual < 0) throw new Error('Margem não pode ser negativa.')

  const centavos = Math.round(custo * 100 * (1 + margemPercentual / 100))
  return arredondarPreco(centavos / 100)
}
