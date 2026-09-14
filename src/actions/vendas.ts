'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import {
  inicioDoDiaNaLoja, horaNaLoja, dataNaLoja, limitesDoMesNaLoja, inicioDoMesNaLoja,
} from '@/lib/data'
import { descreverItemVendido, type ItemVendidoBruto } from '@/lib/venda/item-vendido'
import { executarRpc } from './rpc'

export type { FormaPagamento, Pagamento } from '@/lib/pagamentos'

export type VendaDoDia = {
  id: string
  hora: string
  total: number
  /**
   * A parte desta venda que saiu fiado — zero na esmagadora maioria delas.
   *
   * Sai da soma do dia porque ainda não é receita: desde 2026-09-14 o fiado só
   * conta quando o cliente paga, e aí entra no mês do pagamento. A linha da
   * venda continua mostrando `total`, porque a venda foi aquilo mesmo; quem
   * explica a diferença é o rótulo "Fiado" que já aparece nela.
   */
  fiado: number
  desconto: number
  formasPagamento: string[] // Uma venda pode ter mais de uma: "à vista + fiado"
  status: string
  itens: string[]
}

export type VendaDoMes = VendaDoDia & { dia: string }

/**
 * Um fiado recebido depois, que na tela do dia vira uma linha própria.
 *
 * Sem essas linhas a soma dos dias não fecharia com o total do mês: o dinheiro
 * entrou num dia em que pode não ter havido venda nenhuma, e a tela pareceria
 * quebrada.
 */
export type RecebimentoFiado = {
  id: string
  dia: string
  hora: string
  cliente: string
  valor: number
  forma: string
}

// As duas listagens leem a mesma coisa; só a janela de tempo muda. Manter dois
// selects em paralelo fazia uma delas ganhar campo novo e a outra não.
const CAMPOS_VENDA = `
  id, criado_em, total_liquido, desconto_total, status,
  venda_pagamentos(forma, valor),
  venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
`

type VendaBruta = {
  id: string
  criado_em: string
  total_liquido: number
  desconto_total: number
  status: string
  venda_pagamentos: { forma: string; valor: number }[]
  venda_itens: ItemVendidoBruto[]
}

function paraVendaDoMes(v: VendaBruta): VendaDoMes {
  return {
    id: v.id,
    dia: dataNaLoja(new Date(v.criado_em)),
    hora: horaNaLoja(v.criado_em),
    total: Number(v.total_liquido),
    fiado: v.venda_pagamentos
      .filter((p) => p.forma === 'fiado')
      .reduce((soma, p) => soma + Number(p.valor), 0),
    desconto: Number(v.desconto_total),
    formasPagamento: v.venda_pagamentos.map((p) => p.forma),
    status: v.status,
    itens: v.venda_itens.map(descreverItemVendido),
  }
}

export async function listarVendasDoDia(): Promise<VendaDoDia[]> {
  const supabase = await criarClienteServidor()

  const { data, error } = await supabase
    .from('vendas')
    .select(CAMPOS_VENDA)
    .gte('criado_em', inicioDoDiaNaLoja())
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarVendasDoDia:', error.message)
    throw new Error('Não foi possível carregar as vendas de hoje.')
  }

  return ((data ?? []) as unknown as VendaBruta[]).map(paraVendaDoMes)
}

export async function listarVendasDoMes(mesIso?: string): Promise<VendaDoMes[]> {
  const supabase = await criarClienteServidor()
  const { inicio, fim } = limitesDoMesNaLoja(mesIso ?? inicioDoMesNaLoja())

  const { data, error } = await supabase
    .from('vendas')
    .select(CAMPOS_VENDA)
    .gte('criado_em', inicio)
    .lt('criado_em', fim)
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarVendasDoMes:', error.message)
    throw new Error('Não foi possível carregar as vendas do mês.')
  }

  return ((data ?? []) as unknown as VendaBruta[]).map(paraVendaDoMes)
}

// Mesma dupla de janelas das vendas, pelo mesmo motivo: a tela do dia mostra
// hoje quando está no mês corrente e o mês inteiro quando você volta no tempo.
const CAMPOS_RECEBIMENTO = 'id, criado_em, valor, forma, clientes(nome)'

type RecebimentoBruto = {
  id: string
  criado_em: string
  valor: number
  forma: string
  clientes: { nome: string }
}

function paraRecebimento(r: RecebimentoBruto): RecebimentoFiado {
  return {
    id: r.id,
    dia: dataNaLoja(new Date(r.criado_em)),
    hora: horaNaLoja(r.criado_em),
    cliente: r.clientes.nome,
    valor: Number(r.valor),
    forma: r.forma,
  }
}

export async function listarRecebimentosDoDia(): Promise<RecebimentoFiado[]> {
  const supabase = await criarClienteServidor()

  const { data, error } = await supabase
    .from('pagamentos_fiado')
    .select(CAMPOS_RECEBIMENTO)
    .gte('criado_em', inicioDoDiaNaLoja())
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarRecebimentosDoDia:', error.message)
    throw new Error('Não foi possível carregar os fiados recebidos hoje.')
  }

  return ((data ?? []) as unknown as RecebimentoBruto[]).map(paraRecebimento)
}

export async function listarRecebimentosDoMes(mesIso?: string): Promise<RecebimentoFiado[]> {
  const supabase = await criarClienteServidor()
  const { inicio, fim } = limitesDoMesNaLoja(mesIso ?? inicioDoMesNaLoja())

  const { data, error } = await supabase
    .from('pagamentos_fiado')
    .select(CAMPOS_RECEBIMENTO)
    .gte('criado_em', inicio)
    .lt('criado_em', fim)
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarRecebimentosDoMes:', error.message)
    throw new Error('Não foi possível carregar os fiados recebidos no mês.')
  }

  return ((data ?? []) as unknown as RecebimentoBruto[]).map(paraRecebimento)
}

export async function estornarVenda(vendaId: string): Promise<{ erro?: string }> {
  return executarRpc(
    'estornarVenda',
    'estornar_venda',
    { p_venda_id: vendaId },
    {
      erro: 'Não foi possível estornar a venda.',
      traducoes: [['ja estornada', 'Esta venda já foi estornada.']],
      revalidar: ['/historico', '/estoque', '/'],
    },
  )
}
