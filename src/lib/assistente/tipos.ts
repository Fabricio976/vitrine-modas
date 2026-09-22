export type Mensagem = { papel: 'usuario' | 'assistente'; texto: string }

type AcaoProposta =
  | 'editar_cadastro' | 'ajustar_saldo' | 'excluir' | 'criar' | 'distribuir'
  | 'fundir' | 'desfazer' | 'estimar_custo'

export type FonteWeb = { titulo: string; url: string }

export type ItemProposta = {
  itemId: string
  descricao: string
  campo: string
  de: string
  para: string
  fundeCom: string | null
}

export type Proposta = {
  acao: AcaoProposta
  resumo: string
  reversivel: boolean
  itens: ItemProposta[]
  payload: unknown[]
  fonteWeb: FonteWeb[] | null
}

export type PayloadEdicao = {
  itemId: string
  marcaId: string
  tipoId: string
  preco: number
  marcaIdVisto: string
  tipoIdVisto: string
  precoVisto: number
}

export type PayloadSaldo = {
  itemId: string
  novoSaldo: number
  saldoVisto: number
}

export type PayloadCustoEstimado = {
  itemId: string
  custo: number
}
