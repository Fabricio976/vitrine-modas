/** Fuso da loja. Todo "hoje" do sistema é hoje aqui, não no servidor. */
export const FUSO_LOJA = 'America/Sao_Paulo'

/**
 * Meia-noite de hoje no fuso da loja, em ISO.
 *
 * Não serve `new Date().setHours(0, 0, 0, 0)`: em produção o servidor roda em
 * UTC, então às 22h de terça no Brasil o "hoje" do servidor já é quarta e as
 * vendas da noite sairiam do fechamento de caixa.
 */
// "GMT-03:00" -> "-03:00". Lido em vez de fixado: o Brasil não usa horário de
// verão hoje, mas isso já mudou antes e voltaria a mudar por decreto.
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

/**
 * Início (inclusivo) e fim (exclusivo) de um mês, como instantes ISO no fuso
 * da loja — para filtrar `criado_em` (timestamptz) por `.gte`/`.lt`. Sem
 * argumento, o mês corrente. `mesIso` no formato AAAA-MM-01.
 */
export function limitesDoMesNaLoja(mesIso: string = inicioDoMesNaLoja()): { inicio: string; fim: string } {
  const ano = Number(mesIso.slice(0, 4))
  const mes = Number(mesIso.slice(5, 7))
  const proximoAno = mes === 12 ? ano + 1 : ano
  const proximoMes = mes === 12 ? 1 : mes + 1

  // O deslocamento vem de uma data DENTRO do mês consultado, não de "agora":
  // um mês passado ou futuro pode ter um offset diferente do atual se o
  // horário de verão for reintroduzido, e usar "agora" desalinharia a
  // fronteira da consulta em até uma hora.
  const deslocamento = deslocamentoNaLoja(new Date(`${mesIso}T12:00:00Z`))

  return {
    inicio: `${mesIso}T00:00:00${deslocamento}`,
    fim: `${proximoAno}-${String(proximoMes).padStart(2, '0')}-01T00:00:00${deslocamento}`,
  }
}

/**
 * Primeiro dia do mês corrente no fuso da loja, como AAAA-MM-01.
 *
 * Formato de data pura, e não ISO com Z, porque as views agrupam por
 * `date_trunc('month', criado_em at time zone 'America/Sao_Paulo')`, cujo
 * resultado é timestamp sem fuso — comparar com um instante em UTC erraria o
 * mês inteiro na virada.
 */
export function inicioDoMesNaLoja(agora: Date = new Date()): string {
  return `${dataNaLoja(agora).slice(0, 7)}-01`
}

/** Data de hoje no fuso da loja, como AAAA-MM-DD. */
export function dataNaLoja(agora: Date = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_LOJA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora)
}

/** Hora e minuto de um timestamp, sempre no fuso da loja. */
export function horaNaLoja(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', {
    timeZone: FUSO_LOJA,
    hour: '2-digit',
    minute: '2-digit',
  })
}
