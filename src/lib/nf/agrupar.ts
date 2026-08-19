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

    // A chave do estoque é marca + tipo + tamanho + preço. A marca é a mesma
    // para a nota inteira, então não entra na chave aqui.
    const chave = `${tipoId ?? termoTipo}|${tamanho ?? ''}|${precoSugerido}`
    const existente = mapa.get(chave)

    if (existente) {
      existente.quantidade += item.quantidade
      existente.origens.push(item.descricao)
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
    })
  }

  return [...mapa.values()]
}
