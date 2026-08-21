/**
 * Lê um número no formato brasileiro.
 *
 * Regra: havendo vírgula, ela é o separador decimal e os pontos são milhar.
 * Sem vírgula, o ponto é decimal — um DANFE só escreve milhar acompanhado de
 * centavos ("4.070,05"), nunca sozinho.
 */
export function numeroBr(txt: string): number | null {
  const limpo = txt.trim()
  if (!/^\d+(,\d+)?$|^\d{1,3}(\.\d{3})+(,\d+)?$|^\d+(\.\d+)?$/.test(limpo)) return null

  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo

  const n = Number(normalizado)
  return Number.isFinite(n) ? n : null
}
