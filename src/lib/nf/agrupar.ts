import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'
import { codigoDeIdentificacao } from './codigo-identificacao'

/**
 * Um tamanho dentro de uma linha de conferência.
 *
 * A linha da tela é o que o usuário confere contra a nota física (um cProd, um
 * preço); o estoque continua sendo por tamanho, porque `itens_estoque` é único
 * em marca+tipo+tamanho+preço. Por isso o tamanho não desapareceu do modelo
 * quando saiu da tela: ele virou esta sub-lista, e a importação expande a linha
 * de volta em uma peça por tamanho.
 *
 * O código de barras mora aqui, e não na linha, porque o EAN é **do tamanho**:
 * a bermuda 42 e a 46 do mesmo produto têm EANs diferentes. Guardar os EANs no
 * nível da linha faria cada tamanho herdar os códigos dos outros, e o leitor
 * abriria a peça errada na hora da venda.
 */
export type TamanhoConferencia = {
  tamanho: string | null
  quantidade: number
  origens: string[]
  // Plural: dois SKUs do fabricante (cores diferentes, mesmo tamanho) caem no
  // mesmo tamanho desta linha, cada um com seu EAN, e todos apontam para a
  // mesma peça de estoque.
  codigosBarras: string[]
}

export type LinhaConferencia = {
  chave: string
  tipoId: string | null
  termoTipo: string
  modelo: string | null
  /** Soma de `tamanhos[].quantidade` — o total de peças da linha. */
  quantidade: number
  custoUnitario: number
  tamanhos: TamanhoConferencia[]
  // Plural porque `codigos_identificacao` (o lado do banco) sempre foi
  // um-para-muitos de verdade, e a fusão de peças duplicadas ainda pode
  // acumular mais de um código na mesma peça depois da importação. Aqui, com o
  // código na chave de agrupamento, a lista tem 0 ou 1 item.
  codigosIdentificacao: string[]
  /**
   * Aliquota de ICMS da nota para esta linha, quando todos os itens que
   * cairam nela concordam. Itens divergentes zeram o campo (`null`): a linha
   * vira um custo so, entao nao ha onde guardar duas antecipacoes diferentes
   * — melhor pedir o percentual ao usuario.
   */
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

    // A chave agrupa por CUSTO: dois custos próximos acabariam no mesmo preço
    // depois do arredondamento, e fundir esses lotes perderia o custo real de
    // um deles antes da conferência contra o total da nota.
    //
    // E agrupa por CÓDIGO, sem o tamanho: o fabricante usa um cProd por
    // produto e sufixa o tamanho, então P, M, G e GG do mesmo produto viram
    // uma linha só na tela — é assim que a conferência bate com a nota física,
    // onde o código aparece uma vez. Decisão de 2026-09-12; até então o
    // tamanho entrava na chave e cada um virava um card.
    //
    // Sem código (nota que não traz cProd), o item cai no bucket '' e se junta
    // só por tipo+preço. Os tamanhos continuam separados dentro da linha nos
    // dois casos, então o estoque não muda — só a tela.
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

/** Soma o item ao seu tamanho dentro da linha, criando o tamanho se for o primeiro. */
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
