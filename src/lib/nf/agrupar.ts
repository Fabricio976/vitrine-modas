
import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'
import { codigoDeIdentificacao } from './codigo-identificacao'

/**
 * Um tamanho dentro de uma linha de conferência.
 *
 * A linha da tela é o que o usuário confere contra a nota física 
 * cada tamanho vira uma peça de estoque, e a linha da nota é só o agrupamento visual.
 */
export type TamanhoConferencia = {
  tamanho: string | null
  quantidade: number
  origens: string[]
  codigosBarras: string[]
}

export type LinhaConferencia = {
  chave: string
  tipoId: string | null
  termoTipo: string
  modelo: string | null
  quantidade: number
  custoUnitario: number
  tamanhos: TamanhoConferencia[]
  codigosIdentificacao: string[]
  icmsPercentual: number | null
}

/**
 * Carimbo que identifica uma peça lançada dentro de uma linha da nota.
 *
 * Vai para `movimentos_estoque.nf_linha_chave` e é o que deixa reabrir o mesmo
 * arquivo depois e lançar só o que faltou. Inclui o tamanho porque a linha da
 * tela vira uma peça de estoque por tamanho, e a RPC `importar_nota` recusa
 * duas peças com o mesmo carimbo na mesma nota — repetir a chave da linha nos
 * seus tamanhos derrubava a importação inteira com "linha ja importada".
 */
export function chaveDaPeca(chaveLinha: string, tamanho: string | null): string {
  return `${chaveLinha}|${tamanho ?? ''}`
}

/**
 * Agrupa os itens da nota em linhas de conferência.
 *
 * Aqui não se calcula preço de venda: a linha sai com o custo que veio da nota,
 * e o preço só nasce na tela de conferência, quando o usuário informa a margem
 * daquela nota.
 */
export function agruparLinhas(
  itens: ItemNota[],
  tipos: TipoComAliases[],
): LinhaConferencia[] {
  const mapa = new Map<string, LinhaConferencia>()

  for (const item of itens) {
    const { tipoId, termoTipo, tamanho, modelo } = interpretarDescricao(item.descricao, tipos)
    const codigoIdent = codigoDeIdentificacao(item.codigoProduto, tamanho)
    const chave = `${tipoId ?? termoTipo}|${item.valorUnitario}|${codigoIdent ?? ''}`
    const existente = mapa.get(chave)

    if (existente) {
      existente.quantidade += item.quantidade
      acumularTamanho(existente.tamanhos, tamanho, item)
      if (codigoIdent && !existente.codigosIdentificacao.includes(codigoIdent)) {
        existente.codigosIdentificacao.push(codigoIdent)
      }
      if (existente.icmsPercentual !== item.icmsPercentual) existente.icmsPercentual = null
      continue
    }

    const tamanhos: TamanhoConferencia[] = []
    acumularTamanho(tamanhos, tamanho, item)

    mapa.set(chave, {
      chave,
      tipoId,
      termoTipo,
      modelo,
      quantidade: item.quantidade,
      custoUnitario: item.valorUnitario,
      tamanhos,
      codigosIdentificacao: codigoIdent ? [codigoIdent] : [],
      icmsPercentual: item.icmsPercentual,
    })
  }

  return [...mapa.values()]
}

// Soma o item ao seu tamanho dentro da linha, criando o tamanho se for o primeiro.
function acumularTamanho(tamanhos: TamanhoConferencia[], tamanho: string | null, item: ItemNota): void {
  const existente = tamanhos.find((t) => t.tamanho === tamanho)

  if (existente) {
    existente.quantidade += item.quantidade
    existente.origens.push(item.descricao)
    if (item.codigoBarras) existente.codigosBarras.push(item.codigoBarras)
    return
  }

  tamanhos.push({
    tamanho,
    quantidade: item.quantidade,
    origens: [item.descricao],
    codigosBarras: item.codigoBarras ? [item.codigoBarras] : [],
  })
}
