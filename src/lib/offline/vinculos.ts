export type VinculoNaFila = {
  id: string
  codigo: string
  itemId: string
  criadoEm: string
}

export type ResultadoVinculo =
  | { status: 'criado' }
  | { status: 'ja_existia' }
  | { status: 'conflito'; item_id_atual: string; origem_atual?: string }

export type DesfechoVinculo = {
  acao: 'remover' | 'manter'
  aviso?: 'divergente'
}

export function desfechoDoVinculo(
  resultado: ResultadoVinculo | null,
  itemIdLocal: string,
): DesfechoVinculo {
  if (resultado === null) return { acao: 'manter' }

  if (resultado.status === 'conflito') {
    return resultado.item_id_atual === itemIdLocal
      ? { acao: 'remover' }
      : { acao: 'remover', aviso: 'divergente' }
  }

  return { acao: 'remover' }
}
