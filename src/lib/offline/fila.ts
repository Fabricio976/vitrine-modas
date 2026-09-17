import type { Pagamento } from '@/lib/venda/pagamentos'

export type ItemFila = {
  itemId: string
  quantidade: number
  precoUnitario: number
  descontoUnitario: number
}

export type VendaNaFila = {
  id: string
  criadoEm: string
  itens: ItemFila[]
  pagamentos: Pagamento[]
  tentativas: number
  ultimoErro: string | null
}

export type Desfecho = 'repetir' | 'conflito' | 'ja_existe'

const MAX_TENTATIVAS = 10

const CODIGOS_TRANSITORIOS = new Set([
  '503', '504', '408', '429',
  'PGRST301',  // JWT expirado o refresh resolve quando a rede voltar
])

export function classificarErro(codigo: string | undefined, mensagem: string): Desfecho {
  const texto = mensagem.toLowerCase()

  // A venda ja esta gravada: a primeira tentativa chegou e a resposta se perdeu.
  // Isto e sucesso, nao erro — e exatamente o que o id gerado no celular compra.
  if (codigo === '23505') return 'ja_existe'

  if (
    texto.includes('failed to fetch') ||
    texto.includes('networkerror') ||
    texto.includes('network request failed') ||
    texto.includes('load failed') ||
    texto.includes('timeout')
  ) {
    return 'repetir'
  }

  if (codigo && CODIGOS_TRANSITORIOS.has(codigo)) return 'repetir'
  return 'conflito'
}

/**
 * Da mais antiga para a mais nova. Duas vendas da mesma peca precisam baixar o
 * estoque na ordem em que aconteceram, senao a segunda pode falhar por um saldo
 * que a primeira ainda nao consumiu.
 */
export function ordenarParaEnvio(fila: VendaNaFila[]): VendaNaFila[] {
  return [...fila].sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
}

export function deveDesistir(venda: VendaNaFila): boolean {
  return venda.tentativas >= MAX_TENTATIVAS
}
