import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'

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

    // A chave agrupa por CUSTO: dois custos próximos acabariam no mesmo preço
    // depois do arredondamento, e fundir esses lotes perderia o custo real de
    // um deles antes da conferência contra o total da nota.
    const chave = `${tipoId ?? termoTipo}|${tamanho ?? ''}|${item.valorUnitario}`
    const existente = mapa.get(chave)

    if (existente) {
      existente.quantidade += item.quantidade
      existente.origens.push(item.descricao)
      if (item.codigoBarras) existente.codigosBarras.push(item.codigoBarras)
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
    })
  }

  return [...mapa.values()]
}
