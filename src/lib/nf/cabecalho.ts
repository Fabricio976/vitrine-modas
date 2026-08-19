import { numeroBr } from './numero'

export type CabecalhoNota = {
  chaveAcesso: string | null
  emitente: string | null
  cnpj: string | null
  marcaSugerida: string | null
  valorTotal: number | null
}

// Provedor de e-mail gratuito não diz nada sobre a marca.
const DOMINIOS_GENERICOS = new Set([
  'gmail', 'hotmail', 'outlook', 'yahoo', 'uol', 'bol', 'terra', 'live', 'icloud',
])

export function parsearCabecalho(texto: string): CabecalhoNota {
  return {
    chaveAcesso: extrairChave(texto),
    emitente: extrairEmitente(texto),
    cnpj: extrairCnpj(texto),
    marcaSugerida: extrairMarca(texto),
    valorTotal: extrairValorTotal(texto),
  }
}

function extrairChave(texto: string): string | null {
  // O DANFE imprime a chave de 44 dígitos como onze grupos de quatro.
  const m = texto.match(/\b\d{4}(?:\s+\d{4}){10}\b/)
  if (m) return m[0].replace(/\s+/g, '')

  const cru = texto.match(/\b\d{44}\b/)
  return cru ? cru[0] : null
}

function extrairEmitente(texto: string): string | null {
  // "RECEBEMOS DE <razão social> OS PRODUTOS/SERVIÇOS" é texto obrigatório em
  // todo DANFE, o que faz dele o lugar mais confiável para ler o emitente.
  // [\s\S] em vez do flag /s: o alvo do tsconfig é ES2017, que não tem dotAll.
  const m = texto.match(/RECEBEMOS DE\s+([\s\S]+?)\s+OS PRODUTOS/i)
  return m ? m[1].replace(/\s+/g, ' ').trim() : null
}

function extrairCnpj(texto: string): string | null {
  const m = texto.match(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/)
  return m ? m[1].replace(/\D/g, '') : null
}

function extrairMarca(texto: string): string | null {
  const m = texto.match(/E-?MAIL:\s*\S+@([a-z0-9-]+)\./i)
  if (!m) return null

  const dominio = m[1].toLowerCase()
  if (DOMINIOS_GENERICOS.has(dominio)) return null

  return dominio.charAt(0).toUpperCase() + dominio.slice(1)
}

function extrairValorTotal(texto: string): number | null {
  // \s* atravessa a quebra de linha: no PDF real "VALOR NOTA" e "R$ 4.070,05"
  // saem em linhas separadas.
  const m = texto.match(/VALOR NOTA\s*R\$\s*([\d.,]+)/i)
  return m ? numeroBr(m[1]) : null
}
