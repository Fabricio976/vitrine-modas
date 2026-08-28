import { calcularPrecoVenda, type Arredondamento } from '@/lib/preco'
import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'

export type LinhaConferencia = {
  chave: string
  tipoId: string | null
  termoTipo: string
  tamanho: string | null
  quantidade: number
  custoUnitario: number
  precoSugerido: number
  origens: string[]
  // Plural: a chave de agrupamento nao inclui o modelo, entao dois SKUs do
  // fabricante podem cair na mesma linha, cada um com seu EAN. Todos apontam
  // para a mesma linha de estoque.
  codigosBarras: string[]
}

export function agruparLinhas(
  itens: ItemNota[],
  tipos: TipoComAliases[],
  margem: number,
  arredondamento: Arredondamento,
): LinhaConferencia[] {
  const mapa = new Map<string, LinhaConferencia>()

  for (const item of itens) {
    const { tipoId, termoTipo, tamanho } = interpretarDescricao(item.descricao, tipos)
    const precoSugerido = calcularPrecoVenda(item.valorUnitario, margem, arredondamento)

    // A chave agrupa por CUSTO, não pelo preço sugerido: dois custos
    // diferentes podem arredondar para o mesmo preço de venda (ex.: 39,805 e
    // 39,90 caem ambos em 87,90 no arredondamento 'centavo_90'), e fundir esses
    // lotes pelo preço perderia o custo real de um deles antes da conferência.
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
      quantidade: item.quantidade,
      custoUnitario: item.valorUnitario,
      precoSugerido,
      origens: [item.descricao],
      codigosBarras: item.codigoBarras ? [item.codigoBarras] : [],
    })
  }

  return [...mapa.values()]
}
