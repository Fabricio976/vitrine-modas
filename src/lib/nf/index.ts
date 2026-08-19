import { extrairTextoPdf } from './extrair-texto'
import { parsearItensDanfe, type ItemNota } from './parser-danfe'
import { parsearCabecalho, type CabecalhoNota } from './cabecalho'
import { extrairComGemini } from './gemini'

export type ExtracaoNota = {
  cabecalho: CabecalhoNota
  itens: ItemNota[]
  viaIa: boolean
}

/**
 * Determinístico primeiro, IA depois.
 *
 * O parser resolve o fornecedor principal da loja de graça e na hora. O Gemini
 * só entra quando o parser não reconhece nada — layout de emitente desconhecido
 * ou PDF digitalizado sem camada de texto.
 */
export async function extrairNota(pdf: Uint8Array): Promise<ExtracaoNota> {
  const texto = await extrairTextoPdf(pdf)
  const itens = parsearItensDanfe(texto)

  if (itens.length > 0) {
    return { cabecalho: parsearCabecalho(texto), itens, viaIa: false }
  }

  const viaIa = await extrairComGemini(pdf)
  return { ...viaIa, viaIa: true }
}
