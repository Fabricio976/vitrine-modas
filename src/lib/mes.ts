import { FUSO_LOJA, deslocarMes, inicioDoMesNaLoja } from './data'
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

/**
 * O `?mes=` de uma tela que abre em qualquer mês. Sem parâmetro é o mês
 * corrente, porque é assim que o link do menu chega. Valor malformado vira
 * `null` para a tela dizer que o endereço está errado: cair no mês corrente
 * mostraria o fechamento de outro mês como se fosse o pedido.
 */
export function mesDaUrl(valor: string | string[] | undefined): string | null {
  if (valor === undefined) return inicioDoMesNaLoja()
  if (typeof valor !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(valor)) return null
  return valor
}
