import { FUSO_LOJA } from './data'

/** "AAAA-MM-01" -> "Agosto" (ou "Agosto de 2026" com `comAno`). */
export function rotuloMes(mesIso: string, comAno = false): string {
  const data = new Date(`${mesIso}T12:00:00Z`)
  const texto = data.toLocaleDateString('pt-BR', {
    month: 'long',
    year: comAno ? 'numeric' : undefined,
    timeZone: FUSO_LOJA,
  })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

export function mesAnterior(mesIso: string): string {
  const ano = Number(mesIso.slice(0, 4))
  const mes = Number(mesIso.slice(5, 7))
  const a = mes === 1 ? ano - 1 : ano
  const m = mes === 1 ? 12 : mes - 1
  return `${a}-${String(m).padStart(2, '0')}-01`
}

export function mesSeguinte(mesIso: string): string {
  const ano = Number(mesIso.slice(0, 4))
  const mes = Number(mesIso.slice(5, 7))
  const a = mes === 12 ? ano + 1 : ano
  const m = mes === 12 ? 1 : mes + 1
  return `${a}-${String(m).padStart(2, '0')}-01`
}
