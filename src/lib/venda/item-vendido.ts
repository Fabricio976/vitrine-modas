/**
 * A linha de venda como ela aparece no histórico do dia e no extrato do fiado:
 * "2× Camiseta Maresia G".
 *
 * As duas telas precisam ler igual — é o mesmo item, e ver "2× Camiseta" num
 * lugar e "Camiseta (2)" no outro faria parecer que são registros diferentes.
 * O shape espelha o join de `venda_itens` com `itens_estoque`.
 */
export type ItemVendidoBruto = {
  quantidade: number
  itens_estoque: {
    tamanho: string | null
    marcas: { nome: string }
    tipos_peca: { nome: string }
  }
}

export function descreverItemVendido(item: ItemVendidoBruto): string {
  const { tamanho, marcas, tipos_peca } = item.itens_estoque
  // `tamanho` nulo é a peça em grade sortida, que ainda não tem tamanho — o
  // trim() tira o espaço que sobraria no fim.
  return `${item.quantidade}× ${tipos_peca.nome} ${marcas.nome} ${tamanho ?? ''}`.trim()
}
