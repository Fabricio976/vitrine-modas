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
/**
 * Aliquota interna do ICMS na Paraiba, onde a loja fica.
 *
 * Este numero nao vem da nota: e lei estadual. Hoje sao 20%, desde 01/01/2024
 * (Lei 12.788/2023). Mudou duas vezes em dez anos — 17 para 18 em 2016 (Lei
 * 10.507/2015) e 18 para 20 em 2024 — e nas duas a lei saiu em setembro para
 * valer em janeiro, porque aumento de ICMS depende da anterioridade anual e
 * dos noventa dias. De 2029 a 2032 a reforma tributaria reduz as aliquotas em
 * 1/10 ao ano ate extinguir o imposto em 2033.
 *
 * Fica como constante, e nao em tabela de configuracao, porque `configuracoes`
 * foi removida justamente por ser dado sem tela de edicao (migracao
 * 20260831190000). E porque aqui o valor nao fica escondido: a conferencia da
 * nota mostra a conta inteira ("20% PB - 12% da nota"), entao um numero
 * desatualizado aparece na tela em vez de silenciar.
 */
export const ALIQUOTA_INTERNA_PB = 20

/**
 * Antecipacao do ICMS devida na entrada da mercadoria, derivada da nota.
 *
 * A antecipacao existe para completar a carga tributaria ate a aliquota
 * interna do destino: o que a nota ja recolheu para o estado de origem e
 * abatido e a loja paga a diferenca em guia separada. Por isso ela nao e um
 * numero fixo — muda com a origem do fornecedor. Nordeste recolhe 12% e sobram
 * 8%; Sul/Sudeste recolhe 7% e sobram 13%; mercadoria importada recolhe 4% e
 * sobram 16%.
 *
 * `null` entra quando a leitura da nota nao trouxe aliquota, e `null` sai — a
 * funcao nao chuta. Diferenca negativa (nota com aliquota acima da interna da
 * PB) tambem devolve `null`: nao e uma compra interestadual comum, e inventar
 * um numero ali gravaria custo errado. Nos dois casos quem informa o
 * percentual e o usuario, avisado na tela de que a nota nao trouxe o ICMS.
 */
export function antecipacaoIcms(icmsDaNota: number | null): number | null {
  if (icmsDaNota === null) return null
  if (!Number.isFinite(icmsDaNota) || icmsDaNota < 0) return null
  if (icmsDaNota > ALIQUOTA_INTERNA_PB) return null

  // Centavos de ponto percentual: 20 - 12.5 nao pode virar 7.499999999999999.
  return Math.round((ALIQUOTA_INTERNA_PB - icmsDaNota) * 100) / 100
}

export function custoComImposto(custo: number, impostoPercentual: number): number {
  if (custo < 0) throw new Error('Custo não pode ser negativo.')
  if (impostoPercentual < 0) throw new Error('Imposto não pode ser negativo.')

  if (impostoPercentual === 0) return custo

  return Math.round(custo * 100 * (1 + impostoPercentual / 100)) / 100
}

/**
 * Arredonda um preço para o múltiplo de 5 mais próximo por cima, descartando
 * os centavos: 102,90 vira 105 e 206,90 vira 205, mas 135,90 vira 135 —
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

/**
 * Margem e imposto assumidos quando a peça não veio de nota.
 *
 * Não são configuração do sistema: a margem global foi removida de propósito
 * (20260831120001) porque cada nota tem a sua, informada na conferência. Aqui
 * servem de ponto de partida para peça que nunca teve nota nenhuma, e quem
 * pede a estimativa pode passar outros valores.
 */
export const MARGEM_ESTIMATIVA = 125
export const IMPOSTO_ESTIMATIVA = 10

/**
 * Custo aproximado deduzido do preço de etiqueta — o inverso de
 * `calcularPrecoVenda(custoComImposto(custo, imposto), margem)`.
 *
 * Existe para peça cadastrada fora de nota, que fica sem custo e por isso não
 * entra no lucro apurado. É aproximação por construção, e a imprecisão vem toda
 * de `arredondarPreco`: ela descarta os centavos e sobe para o múltiplo de 5,
 * então a volta é ambígua. Com margem 125 e imposto 10, preço 160 pode ter
 * nascido de qualquer custo entre 63,03 e 65,05 — esta função devolve 64,646.
 *
 * Três casas porque é o que `itens_estoque.custo_medio` guarda (numeric(10,3)).
 */
export function estimarCustoPorPreco(
  preco: number,
  margemPercentual: number = MARGEM_ESTIMATIVA,
  impostoPercentual: number = IMPOSTO_ESTIMATIVA,
): number {
  if (preco <= 0) throw new Error('Preço precisa ser maior que zero.')
  if (margemPercentual < 0) throw new Error('Margem não pode ser negativa.')
  if (impostoPercentual < 0) throw new Error('Imposto não pode ser negativo.')

  const divisor = (1 + impostoPercentual / 100) * (1 + margemPercentual / 100)
  return Math.round((preco / divisor) * 1000) / 1000
}
