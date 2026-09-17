export const FUSO_LOJA = 'America/Sao_Paulo'

function deslocamentoNaLoja(agora: Date): string {
  const nomeDoFuso = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO_LOJA,
    timeZoneName: 'longOffset',
  })
    .formatToParts(agora)
    .find((p) => p.type === 'timeZoneName')?.value

  return nomeDoFuso?.replace('GMT', '') || '+00:00'
}

export function inicioDoDiaNaLoja(agora: Date = new Date()): string {
  return `${dataNaLoja(agora)}T00:00:00${deslocamentoNaLoja(agora)}`
}

export function limitesDoMesNaLoja(mesIso: string = inicioDoMesNaLoja()): { inicio: string; fim: string } {

const deslocamento = deslocamentoNaLoja(new Date(`${mesIso}T12:00:00Z`))

  return {
    inicio: `${mesIso}T00:00:00${deslocamento}`,
    fim: `${deslocarMes(mesIso, 1)}T00:00:00${deslocamento}`,
  }
}

export function deslocarMes(mesIso: string, meses: number): string {
  const ano = Number(mesIso.slice(0, 4))
  const mes = Number(mesIso.slice(5, 7))
  const data = new Date(Date.UTC(ano, mes - 1 + meses, 1, 12))
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}-01`
}

export function inicioDoMesNaLoja(agora: Date = new Date()): string {
  return `${dataNaLoja(agora).slice(0, 7)}-01`
}

export function dataNaLoja(agora: Date = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_LOJA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora)
}

export function horaNaLoja(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', {
    timeZone: FUSO_LOJA,
    hour: '2-digit',
    minute: '2-digit',
  })
}
