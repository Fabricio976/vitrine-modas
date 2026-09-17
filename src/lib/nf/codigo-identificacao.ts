import { normalizar } from '@/lib/texto'

/**
 * Código de identificação da peça: o `cProd` da nota sem o sufixo de tamanho.
 *
 * Quando o código NÃO termina com o tamanho, devolve o código inteiro. É
 * escolha deliberada: um fornecedor com outro padrão passa a ter um código
 * por tamanho (não agrupa nada) em vez de agrupar peças que não são a mesma.
 * O valor devolvido é sempre o código real que veio na nota, nunca um
 * substituto — não há como confundir isso com falha de leitura.
 */
export function codigoDeIdentificacao(
  codigoProduto: string | null,
  tamanho: string | null,
): string | null {
  const codigo = codigoProduto?.trim()
  if (!codigo) return null

  const sufixo = tamanho?.trim()
  if (!sufixo) return codigo

  const terminaComTamanho = normalizar(codigo).endsWith(normalizar(sufixo))
  if (!terminaComTamanho || codigo.length <= sufixo.length) return codigo

  return codigo.slice(0, codigo.length - sufixo.length)
}
