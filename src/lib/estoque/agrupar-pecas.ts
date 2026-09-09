import type { LinhaEstoque } from '@/actions/estoque'
import { compararTamanhos } from '@/lib/tamanhos'

/** Uma peça da arara: a linha de estoque sem a dimensão tamanho. */
export type Peca = {
  chave: string
  marca: string
  marcaId: string
  tipo: string
  /** Só quando todos os tamanhos concordam — ver agruparEmPecas. */
  modelo: string | null
  preco: number
  saldo: number
  itens: LinhaEstoque[]
  codigos: string[]
}

/**
 * Agrupa as linhas de estoque em peças: `marca + tipo + preço`.
 *
 * Cor e modelo NÃO separam peça — quatro Walkshorts de cores diferentes ao
 * mesmo preço são uma peça com quatro tamanhos. Como uma peça pode então
 * conter modelos diferentes, o nome do modelo só aparece quando todos os
 * tamanhos trazem o mesmo: nomear a peça com um dos modelos seria mentira.
 */
export function agruparEmPecas(itens: LinhaEstoque[]): Peca[] {
  const mapa = new Map<string, Peca>()

  for (const item of itens) {
    const chave = `${item.marcaId}|${item.tipo}|${item.preco}`
    const peca = mapa.get(chave)

    if (peca) {
      peca.itens.push(item)
      peca.saldo += item.saldo
      continue
    }

    mapa.set(chave, {
      chave,
      marca: item.marca,
      marcaId: item.marcaId,
      tipo: item.tipo,
      modelo: item.modelo,
      preco: item.preco,
      saldo: item.saldo,
      itens: [item],
      codigos: [],
    })
  }

  for (const peca of mapa.values()) {
    peca.itens.sort((a, b) => compararTamanhos(a.tamanho, b.tamanho))
    peca.modelo = peca.itens.every((i) => i.modelo === peca.itens[0].modelo)
      ? peca.itens[0].modelo
      : null
    peca.codigos = [...new Set(peca.itens.flatMap((i) => i.codigos))]
  }

  return [...mapa.values()].sort((a, b) =>
    `${a.tipo} ${a.modelo ?? ''}`.localeCompare(`${b.tipo} ${b.modelo ?? ''}`, 'pt-BR'),
  )
}
