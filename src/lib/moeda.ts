export function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function comoPercentual(n: number): string {
  return String(n).replace('.', ',')
}
