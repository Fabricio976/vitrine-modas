// Os dois campos de desconto da tela do carrinho sao espelho um do outro:
// preencheu reais, a porcentagem aparece; preencheu porcentagem, os reais
// aparecem. Ambos saem arredondados ao centavo / centesimo para o valor
// exibido ser exatamente o valor gravado.

import { emCentavos } from '@/lib/pagamentos'

export function reaisDePercentual(subtotal: number, percentual: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || percentual <= 0) return 0
  const centavos = Math.min(base, Math.round((base * percentual) / 100))
  return centavos / 100
}

export function percentualDeReais(subtotal: number, reais: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || reais <= 0) return 0
  const desconto = Math.min(base, emCentavos(reais))
  return Math.round((desconto / base) * 10000) / 100
}
