import { extractText, getDocumentProxy } from 'unpdf'

/**
 * Extrai o texto de um PDF.
 *
 * mergePages: false mantém uma string por página, e as páginas são unidas por
 * quebra de linha para que um bloco de item nunca atravesse a emenda sem
 * separador — o parser depende dos limites de linha.
 *
 * getDocumentProxy é chamado à parte (em vez de passar o buffer direto para
 * extractText) porque, sob o runtime da Cloudflare, a chamada de um passo só
 * lançava "Cannot perform %TypedArray%.prototype.values on a detached or
 * out-of-bounds ArrayBuffer" — o mesmo PDF lia normalmente em Node puro.
 */
export async function extrairTextoPdf(buffer: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(buffer)
  const { text } = await extractText(pdf, { mergePages: false })
  return (Array.isArray(text) ? text : [text]).join('\n')
}
