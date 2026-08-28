'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import {
  inicioDoDiaNaLoja, horaNaLoja, dataNaLoja, limitesDoMesNaLoja, inicioDoMesNaLoja,
} from '@/lib/data'

export type { FormaPagamento, Pagamento } from '@/lib/pagamentos'

export type VendaDoDia = {
  id: string
  hora: string
  total: number
  desconto: number
  formasPagamento: string[] // Uma venda pode ter mais de uma: "dinheiro + fiado"
  status: string
  itens: string[]
}

export async function listarVendasDoDia(): Promise<VendaDoDia[]> {
  const supabase = await criarClienteServidor()

  const { data, error } = await supabase
    .from('vendas')
    .select(`
      id, criado_em, total_liquido, desconto_total, status,
      venda_pagamentos(forma, valor),
      venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
    `)
    .gte('criado_em', inicioDoDiaNaLoja())
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarVendasDoDia:', error.message)
    throw new Error('Não foi possível carregar as vendas de hoje.')
  }

  type Bruto = {
    id: string; criado_em: string; total_liquido: number; desconto_total: number
    status: string
    venda_pagamentos: { forma: string; valor: number }[]
    venda_itens: {
      quantidade: number
      itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
    }[]
  }

  return ((data ?? []) as unknown as Bruto[]).map((v) => ({
    id: v.id,
    hora: horaNaLoja(v.criado_em),
    total: Number(v.total_liquido),
    desconto: Number(v.desconto_total),
    formasPagamento: v.venda_pagamentos.map((p) => p.forma),
    status: v.status,
    itens: v.venda_itens.map((i) =>
      `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
    ),
  }))
}

export type VendaDoMes = VendaDoDia & { dia: string }

export async function listarVendasDoMes(mesIso?: string): Promise<VendaDoMes[]> {
  const supabase = await criarClienteServidor()
  const { inicio, fim } = limitesDoMesNaLoja(mesIso ?? inicioDoMesNaLoja())

  const { data, error } = await supabase
    .from('vendas')
    .select(`
      id, criado_em, total_liquido, desconto_total, status,
      venda_pagamentos(forma, valor),
      venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
    `)
    .gte('criado_em', inicio)
    .lt('criado_em', fim)
    .order('criado_em', { ascending: false })

  if (error) {
    console.error('listarVendasDoMes:', error.message)
    throw new Error('Não foi possível carregar as vendas do mês.')
  }

  type Bruto = {
    id: string; criado_em: string; total_liquido: number; desconto_total: number
    status: string
    venda_pagamentos: { forma: string; valor: number }[]
    venda_itens: {
      quantidade: number
      itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
    }[]
  }

  return ((data ?? []) as unknown as Bruto[]).map((v) => ({
    id: v.id,
    dia: dataNaLoja(new Date(v.criado_em)),
    hora: horaNaLoja(v.criado_em),
    total: Number(v.total_liquido),
    desconto: Number(v.desconto_total),
    formasPagamento: v.venda_pagamentos.map((p) => p.forma),
    status: v.status,
    itens: v.venda_itens.map((i) =>
      `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
    ),
  }))
}

export async function estornarVenda(vendaId: string): Promise<{ erro?: string }> {
  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })

  if (error) {
    console.error('estornarVenda:', error.message)
    return {
      erro: error.message.includes('ja estornada')
        ? 'Esta venda já foi estornada.'
        : 'Não foi possível estornar a venda.',
    }
  }

  revalidatePath('/historico')
  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}
