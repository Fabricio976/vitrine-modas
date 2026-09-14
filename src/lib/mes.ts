import { FUSO_LOJA, deslocarMes } from './data'
import { capitalizar } from './texto'

/** "AAAA-MM-01" -> "Agosto" (ou "Agosto de 2026" com `comAno`). */
export function rotuloMes(mesIso: string, comAno = false): string {
  const data = new Date(`${mesIso}T12:00:00Z`)
  return capitalizar(data.toLocaleDateString('pt-BR', {
    month: 'long',
    year: comAno ? 'numeric' : undefined,
    timeZone: FUSO_LOJA,
  }))
}

export function mesAnterior(mesIso: string): string {
  return deslocarMes(mesIso, -1)
}

export function mesSeguinte(mesIso: string): string {
  return deslocarMes(mesIso, 1)
}

/** Os `quantidade` meses até `mesIso` (inclusive), do mais antigo para o mais novo. */
export function ultimosMeses(mesIso: string, quantidade: number): string[] {
  return Array.from({ length: quantidade }, (_, i) => deslocarMes(mesIso, i - quantidade + 1))
}
