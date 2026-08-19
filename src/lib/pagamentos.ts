// Uma venda pode ser paga por varias formas ao mesmo tempo (parte dinheiro,
// parte fiado). A soma das partes tem que bater com o total liquido exato —
// e a comparacao acontece em centavos inteiros, nunca em float.

export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao' | 'fiado'

export type Pagamento = {
  forma: FormaPagamento
  valor: number
  /** So o fiado tem dono: e a pessoa que ficou devendo. */
  clienteId?: string
}

export type Rateio = { ok: true } | { ok: false; erro: string }

export const ROTULO_FORMA: Record<FormaPagamento, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  cartao: 'Cartão',
  fiado: 'Fiado',
}

/** Reais -> centavos inteiros. Arredonda porque 8.29 * 100 = 828.99999... */
export function emCentavos(valor: number): number {
  return Math.round(valor * 100)
}

function emReais(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',')
}

export function validarRateio(totalLiquido: number, pagamentos: Pagamento[]): Rateio {
  if (pagamentos.length === 0) {
    return { ok: false, erro: 'Escolha ao menos uma forma de pagamento.' }
  }

  for (const p of pagamentos) {
    if (emCentavos(p.valor) <= 0) {
      return { ok: false, erro: 'Todo pagamento precisa de um valor maior que zero.' }
    }
    if (p.forma === 'fiado' && !p.clienteId) {
      return { ok: false, erro: 'Escolha quem está levando fiado.' }
    }
    if (p.forma !== 'fiado' && p.clienteId) {
      return { ok: false, erro: 'Só o fiado fica no nome de alguém.' }
    }
  }

  // Duas linhas de fiado na mesma venda dariam duas dividas separadas pela
  // mesma peca — sempre erro de digitacao, nunca intencao.
  if (pagamentos.filter((p) => p.forma === 'fiado').length > 1) {
    return { ok: false, erro: 'Uma venda só pode ter um fiado.' }
  }

  const alvo = emCentavos(totalLiquido)
  const soma = pagamentos.reduce((acc, p) => acc + emCentavos(p.valor), 0)

  if (soma < alvo) return { ok: false, erro: `Falta R$ ${emReais(alvo - soma)} para fechar a venda.` }
  if (soma > alvo) return { ok: false, erro: `Passou R$ ${emReais(soma - alvo)} do total da venda.` }

  return { ok: true }
}
