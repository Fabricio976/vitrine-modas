import { extractText } from 'unpdf'

/**
 * Extrai o texto de um PDF.
 *
 * mergePages: false mantém uma string por página, e as páginas são unidas por
 * quebra de linha para que um bloco de item nunca atravesse a emenda sem
 * separador — o parser depende dos limites de linha.
 */
export async function extrairTextoPdf(buffer: Uint8Array): Promise<string> {
  const { text } = await extractText(buffer, { mergePages: false })
  return (Array.isArray(text) ? text : [text]).join('\n')
}
