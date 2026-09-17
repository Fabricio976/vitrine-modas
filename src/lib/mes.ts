import { FUSO_LOJA, deslocarMes } from './data'
import { capitalizar } from './texto'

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

export function ultimosMeses(mesIso: string, quantidade: number): string[] {
  return Array.from({ length: quantidade }, (_, i) => deslocarMes(mesIso, i - quantidade + 1))
}
