// As decisoes da fila de envio, separadas do IndexedDB e da rede para poderem
// ser testadas sozinhas. E aqui que um erro custa uma venda de verdade.

import type { Pagamento } from '@/lib/pagamentos'

export type ItemFila = {
  itemId: string
  quantidade: number
  precoUnitario: number
  descontoUnitario: number
}

export type VendaNaFila = {
  /** Gerado no celular, na hora da venda. E a chave de idempotencia. */
  id: string
  /** Hora real da venda em ISO, nao a hora do envio. */
  criadoEm: string
  itens: ItemFila[]
  pagamentos: Pagamento[]
  tentativas: number
  ultimoErro: string | null
}

export type Desfecho = 'repetir' | 'conflito' | 'ja_existe'

/** Depois disto o app para de tentar sozinho e pede olho humano. */
export const MAX_TENTATIVAS = 10

const CODIGOS_TRANSITORIOS = new Set([
  '503', '504', '408', '429',
  'PGRST301',  // JWT expirado — o refresh resolve quando a rede voltar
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

  // Todo o resto — estoque insuficiente, item apagado, RPC que sumiu — nao
  // melhora sozinho. Repetir para sempre seria a venda desaparecer em silencio;
  // vai para a tela de pendencias, onde uma pessoa decide.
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

/** true = parar de tentar automatico. NUNCA significa apagar a venda. */
export function deveDesistir(venda: VendaNaFila): boolean {
  return venda.tentativas >= MAX_TENTATIVAS
}
