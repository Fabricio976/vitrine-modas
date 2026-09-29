import type { VendaNaFila } from '@/lib/offline/fila'

export function venda(over: Partial<VendaNaFila> = {}): VendaNaFila {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    criadoEm: '2026-08-17T18:00:00.000Z',
    itens: [{ itemId: 'i1', quantidade: 1, precoUnitario: 100, descontoUnitario: 0 }],
    pagamentos: [{ forma: 'avista', valor: 100 }],
    tentativas: 0,
    ultimoErro: null,
    ...over,
  }
}
