/** Reais com duas casas, no formato pt-BR (vírgula decimal). Sem o símbolo "R$". */
export function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
