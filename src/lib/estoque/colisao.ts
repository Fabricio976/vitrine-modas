import type { LinhaEstoque } from '@/lib/estoque/tipos.ts'

/**
 * A peça que já ocupa a combinação que uma edição está prestes a criar.
 *
 * Serve para AVISAR antes de fundir — o banco funde de qualquer jeito
 * (editar_item_estoque), porque recusar recriaria o beco sem saída antigo.
 * Aqui é só o que a tela consegue enxergar sem ida ao servidor; a decisão
 * final continua sendo do Postgres, que enxerga o que a tela não carregou.
 */
export function acharColisao(
  itens: LinhaEstoque[],
  alvo: { marcaId: string; tipo: string; tamanho: string | null; preco: number; ignorarId: string },
): LinhaEstoque | null {
  return itens.find((i) =>
    i.id !== alvo.ignorarId &&
    i.marcaId === alvo.marcaId &&
    i.tipo === alvo.tipo &&
    i.tamanho === alvo.tamanho &&
    i.preco === alvo.preco,
  ) ?? null
}
