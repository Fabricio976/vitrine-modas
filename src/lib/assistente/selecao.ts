import type { Proposta } from './tipos'

/**
 * Os ids de PEÇA de uma proposta, sem repetir.
 *
 * Uma peça pode render mais de uma linha na tela (mudou tipo E preço), mas a
 * seleção é por peça: `editar_peca` corrige o cadastro inteiro de uma vez, e
 * deixar marcar "o preço sim, o tipo não" prometeria algo que o banco não faz.
 */
export function idsDaProposta(proposta: Proposta): string[] {
  return [...new Set(proposta.itens.map((i) => i.itemId))]
}

export function idsSelecionados(proposta: Proposta, desmarcados: Set<string>): string[] {
  return idsDaProposta(proposta).filter((id) => !desmarcados.has(id))
}
