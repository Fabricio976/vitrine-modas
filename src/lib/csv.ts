/** Escape RFC 4180: aspas quando o valor tem vírgula, aspas ou quebra de linha. */
function campo(valor: unknown): string {
  if (valor === null || valor === undefined) return ''

  const texto = String(valor)
  if (!/["\r\n,]/.test(texto)) return texto

  return `"${texto.replace(/"/g, '""')}"`
}

export function paraCsv(linhas: Record<string, unknown>[]): string {
  if (linhas.length === 0) return ''

  const colunas = Object.keys(linhas[0])
  const cabecalho = colunas.map(campo).join(',')
  const corpo = linhas.map((l) => colunas.map((c) => campo(l[c])).join(','))

  return [cabecalho, ...corpo].join('\r\n')
}
