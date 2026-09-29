/**
 * O formato das peças como o resto do app as enxerga.
 *
 * Mora aqui, e não em `@/actions/estoque`, porque aquele arquivo é `'use
 * server'`: importá-lo arrasta `next/headers` e o runtime do Next junto. Quem
 * só precisa saber o FORMATO de uma peça — a montagem de proposta, os filtros
 * do assistente, a Edge Function que roda em Deno — importa deste módulo, que
 * é puro e não sabe de onde os dados vieram.
 *
 * `@/actions/estoque` continua reexportando os dois nomes, então o código que
 * já os importava de lá não precisa mudar.
 */

export type LinhaEstoque = {
  id: string
  marca: string
  marcaId: string
  tipo: string
  tipoId: string
  modelo: string | null
  tamanho: string | null
  preco: number
  saldo: number
  pendenteTamanho: boolean
  codigos: string[]
}

/** Peça que entrou fora de nota e nunca recebeu custo. */
export type PecaSemCusto = {
  itemId: string
  marca: string
  tipo: string
  tamanho: string | null
  preco: number
  saldo: number
}
