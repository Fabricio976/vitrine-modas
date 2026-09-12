import type { LinhaEstoque } from '@/actions/estoque'
import { compararTamanhos } from '@/lib/tamanhos'

/**
 * O mínimo que uma linha precisa ter para virar peça.
 *
 * `LinhaEstoque` (o estoque, online) e `LinhaCatalogo` (o catálogo offline da
 * venda) atendem os dois. É o que deixa as duas telas agruparem pela MESMA
 * regra, em vez de cada uma reimplementar "marca + tipo + preço" e as duas
 * divergirem com o tempo.
 */
export type LinhaAgrupavel = {
  id: string
  marca: string
  tipo: string
  modelo: string | null
  tamanho: string | null
  preco: number
  saldo: number
  /**
   * Ausente no catálogo offline, que não sincroniza código de identificação.
   * É ausência de dado de verdade — a venda não mostra código —, não uma
   * leitura que falhou.
   */
  codigos?: string[]
}

/** Uma peça da arara: a linha de estoque sem a dimensão tamanho. */
export type Peca<T extends LinhaAgrupavel = LinhaEstoque> = {
  chave: string
  marca: string
  tipo: string
  /** Só quando todos os tamanhos concordam — ver agruparEmPecas. */
  modelo: string | null
  preco: number
  saldo: number
  itens: T[]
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
export function agruparEmPecas<T extends LinhaAgrupavel>(itens: T[]): Peca<T>[] {
  const mapa = new Map<string, Peca<T>>()

  for (const item of itens) {
    // Pelo NOME da marca, e não pelo id: `marcas_nome_norm_uidx` garante que
    // o nome é único, e o catálogo offline da venda não carrega o id.
    const chave = `${item.marca}|${item.tipo}|${item.preco}`
    const peca = mapa.get(chave)

    if (peca) {
      peca.itens.push(item)
      peca.saldo += item.saldo
      continue
    }

    mapa.set(chave, {
      chave,
      marca: item.marca,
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
    peca.codigos = [...new Set(peca.itens.flatMap((i) => i.codigos ?? []))]
  }

  return [...mapa.values()].sort((a, b) =>
    `${a.tipo} ${a.modelo ?? ''}`.localeCompare(`${b.tipo} ${b.modelo ?? ''}`, 'pt-BR'),
  )
}
