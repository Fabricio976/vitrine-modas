export type Arredondamento = 'nenhum' | 'centavo_90' | 'inteiro'

/**
 * Preço de venda a partir do custo da nota mais a margem.
 *
 * O cálculo é feito em centavos (inteiros) para manter ponto flutuante binário
 * fora do resultado: 39.81 * 2.2 é 87.58200000000001 em IEEE-754, e um preço
 * que o cliente vê não pode depender disso.
 */
export function calcularPrecoVenda(
  custo: number,
  margemPercentual: number,
  arredondamento: Arredondamento,
): number {
  if (custo < 0) throw new Error('Custo não pode ser negativo.')
  if (margemPercentual < 0) throw new Error('Margem não pode ser negativa.')

  const centavos = Math.round(custo * 100 * (1 + margemPercentual / 100))

  switch (arredondamento) {
    case 'nenhum':
      return centavos / 100

    case 'inteiro':
      return Math.ceil(centavos / 100)

    case 'centavo_90': {
      const reais = Math.floor(centavos / 100)
      const resto = centavos % 100
      // Ainda cabe em ,90 dentro do mesmo real -> fica nele; senão sobe um.
      const centavosFinais = resto <= 90 ? reais * 100 + 90 : (reais + 1) * 100 + 90
      return centavosFinais / 100
    }
  }
}
