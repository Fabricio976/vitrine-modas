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
  desconto: number
  formasPagamento: string[] // Uma venda pode ter mais de uma: "à vista + fiado"
  status: string
  itens: string[]
}

export type VendaDoMes = VendaDoDia & { dia: string }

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
