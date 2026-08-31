import { extrairTextoPdf } from './extrair-texto'
import { parsearItensDanfe, type ItemNota } from './parser-danfe'
import { parsearCabecalho, type CabecalhoNota } from './cabecalho'
import { parsearNotaXml } from './parser-xml'
import { extrairComGemini } from './gemini'

export type ExtracaoNota = {
  cabecalho: CabecalhoNota
  itens: ItemNota[]
  viaIa: boolean
}

/**
 * O XML e a nota fiscal; o PDF e a representação impressa dela. Quando o XML
 * existe não há layout para reconstruir, não há IA envolvida e o código de
 * barras vem junto — o PDF não tem `cEAN` em lugar nenhum.
 */
export async function extrairNota(bytes: Uint8Array): Promise<ExtracaoNota> {
  if (ehPdf(bytes)) return extrairNotaPdf(bytes)
  if (ehXml(bytes)) return { ...parsearNotaXml(decodificar(bytes)), viaIa: false }

  throw new Error('Arquivo não reconhecido como PDF nem como XML de nota fiscal.')
}

/**
 * Determinístico primeiro, IA depois.
 *
 * O parser resolve o fornecedor principal da loja de graça e na hora. O Gemini
 * só entra quando o parser não reconhece nada — layout de emitente desconhecido
 * ou PDF digitalizado sem camada de texto.
 */
async function extrairNotaPdf(pdf: Uint8Array): Promise<ExtracaoNota> {
  const texto = await extrairTextoPdf(pdf)
  const itens = parsearItensDanfe(texto)

  if (itens.length > 0) {
    return { cabecalho: parsearCabecalho(texto), itens, viaIa: false }
  }

  const viaIa = await extrairComGemini(pdf)
  return { ...viaIa, viaIa: true }
}

// Assinatura de arquivo, não MIME nem extensão: o navegador reporta upload de
// XML de forma inconsistente (text/xml, application/xml, ou vazio no iOS).
const ASSINATURA_PDF = [0x25, 0x50, 0x44, 0x46] // "%PDF"

function ehPdf(bytes: Uint8Array): boolean {
  return ASSINATURA_PDF.every((b, i) => bytes[i] === b)
}

function ehXml(bytes: Uint8Array): boolean {
  return bytes[primeiroSignificativo(bytes)] === 0x3c // "<"
}

/** Pula BOM UTF-8 e espaço em branco antes do prólogo. */
function primeiroSignificativo(bytes: Uint8Array): number {
  let i = 0
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++
  return i
}

/**
 * NF-e costuma vir em UTF-8, mas emissor antigo ainda manda ISO-8859-1. Ler
 * latin-1 como UTF-8 destroi acento na descrição, e a descrição é o que casa o
 * tipo de peça na conferência — o estrago não apareceria como erro, só como
 * item sem tipo reconhecido.
 */
function decodificar(bytes: Uint8Array): string {
  const inicio = new TextDecoder('utf-8').decode(bytes.slice(0, 200))
  const m = inicio.match(/encoding\s*=\s*["']([\w-]+)["']/i)
  const rotulo = m?.[1]?.toLowerCase()

  if (rotulo && rotulo !== 'utf-8' && rotulo !== 'utf8') {
    return new TextDecoder(rotulo).decode(bytes)
  }
  return new TextDecoder('utf-8').decode(bytes)
}
