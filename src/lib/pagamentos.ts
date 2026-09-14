// Uma venda pode ser paga por varias formas ao mesmo tempo (parte dinheiro,
// parte fiado). A soma das partes tem que bater com o total liquido exato —
// e a comparacao acontece em centavos inteiros, nunca em float.

import { formatarReal } from '@/lib/formatar'

/** As formas que a tela oferece hoje. Pix e dinheiro viraram 'avista'. */
export type FormaPagamento = 'avista' | 'cartao' | 'fiado'

// O banco ainda guarda 'pix' e 'dinheiro' nas vendas anteriores a 2026-09-14.
// Nenhuma venda nova nasce assim, mas o historico do dia e o extrato do fiado
// leem essas linhas e precisam saber como chamar cada uma.
export type FormaGravada = FormaPagamento | 'pix' | 'dinheiro'

export type Pagamento = {
  forma: FormaPagamento
  valor: number
  /** So o fiado tem dono: e a pessoa que ficou devendo. */
  clienteId?: string
}

export type Rateio = { ok: true } | { ok: false; erro: string }

export const ROTULO_FORMA: Record<FormaGravada, string> = {
  avista: 'À vista',
  cartao: 'Cartão',
  fiado: 'Fiado',
  pix: 'Pix',
  dinheiro: 'Dinheiro',
}

/** Rotulo de uma forma lida do banco, que chega como texto solto. */
export function rotuloDaForma(forma: string): string {
  return ROTULO_FORMA[forma as FormaGravada] ?? forma
}

/** Reais -> centavos inteiros. Arredonda porque 8.29 * 100 = 828.99999... */
export function emCentavos(valor: number): number {
  return Math.round(valor * 100)
}

function emReais(centavos: number): string {
  return formatarReal(centavos / 100)
}

export function validarRateio(totalLiquido: number, pagamentos: Pagamento[]): Rateio {
  const alvo = emCentavos(totalLiquido)

  // Peca dada de graca (desconto de 100%) fecha com ZERO pagamentos, e essa e
  // a unica venda que pode. Nao da para representar de outro jeito: o banco
  // recusa linha de pagamento com `check (valor > 0)`, entao "pagou R$ 0" nao
  // existe. Precisa vir antes da checagem de lista vazia, senao a tela barra o
  // brinde antes de chegar aqui.
  if (alvo === 0) {
    return pagamentos.length === 0
      ? { ok: true }
      : { ok: false, erro: 'Venda de graça não tem forma de pagamento.' }
  }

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

  const soma = pagamentos.reduce((acc, p) => acc + emCentavos(p.valor), 0)

  if (soma < alvo) return { ok: false, erro: `Falta R$ ${emReais(alvo - soma)} para fechar a venda.` }
  if (soma > alvo) return { ok: false, erro: `Passou R$ ${emReais(soma - alvo)} do total da venda.` }

  return { ok: true }
}
