import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'
import { codigoDeIdentificacao } from './codigo-identificacao'

export type LinhaConferencia = {
  chave: string
  tipoId: string | null
  termoTipo: string
  tamanho: string | null
  modelo: string | null
  quantidade: number
  custoUnitario: number
  origens: string[]
  // Plural: a chave de agrupamento nao inclui o modelo, entao dois SKUs do
  // fabricante podem cair na mesma linha, cada um com seu EAN. Todos apontam
  // para a mesma linha de estoque.
  codigosBarras: string[]
  // Plural pelo mesmo motivo de codigosBarras: a chave de agrupamento não
  // inclui modelo nem cor, então vários produtos do fabricante caem nesta
  // linha, cada um com seu código de identificação. Todos apontam para a
  // mesma linha de estoque.
  codigosIdentificacao: string[]
}

/**
 * Agrupa os itens da nota em linhas de estoque.
 *
 * Aqui não se calcula preço de venda: a linha sai com o custo que veio da nota,
 * e o preço só nasce na tela de conferência, quando o usuário informa o imposto
 * pago por fora e a margem daquela nota.
 */
export function agruparLinhas(
  itens: ItemNota[],
  tipos: TipoComAliases[],
): LinhaConferencia[] {
  const mapa = new Map<string, LinhaConferencia>()

  for (const item of itens) {
    const { tipoId, termoTipo, tamanho, modelo } = interpretarDescricao(item.descricao, tipos)
    const codigoIdent = codigoDeIdentificacao(item.codigoProduto, tamanho)

    // A chave agrupa por CUSTO: dois custos próximos acabariam no mesmo preço
    // depois do arredondamento, e fundir esses lotes perderia o custo real de
    // um deles antes da conferência contra o total da nota.
    const chave = `${tipoId ?? termoTipo}|${tamanho ?? ''}|${item.valorUnitario}`
    const existente = mapa.get(chave)

    if (existente) {
      existente.quantidade += item.quantidade
      existente.origens.push(item.descricao)
      if (item.codigoBarras) existente.codigosBarras.push(item.codigoBarras)
      if (codigoIdent && !existente.codigosIdentificacao.includes(codigoIdent)) {
        existente.codigosIdentificacao.push(codigoIdent)
      }
      continue
    }

    mapa.set(chave, {
      chave,
      tipoId,
      termoTipo,
      tamanho,
      modelo,
      quantidade: item.quantidade,
      custoUnitario: item.valorUnitario,
      origens: [item.descricao],
      codigosBarras: item.codigoBarras ? [item.codigoBarras] : [],
      codigosIdentificacao: codigoIdent ? [codigoIdent] : [],
    })
  }

  return [...mapa.values()]
}
