'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import {
  inicioDoDiaNaLoja, horaNaLoja, dataNaLoja, limitesDoMesNaLoja, inicioDoMesNaLoja,
} from '@/lib/data'
import { validarRateio, type Pagamento } from '@/lib/pagamentos'

export type { FormaPagamento, Pagamento } from '@/lib/pagamentos'

export type ItemCarrinho = {
  itemId: string
  rotulo: string
  preco: number
  quantidade: number
  desconto: number
}

export async function finalizarVenda(
  itens: ItemCarrinho[],
  pagamentos: Pagamento[],
): Promise<{ erro?: string; vendaId?: string }> {
  if (itens.length === 0) return { erro: 'Adicione ao menos uma peça.' }

  // O mesmo cálculo que a RPC refaz no banco. Validar aqui é o que dá a
  // mensagem boa ("falta R$ 89,90") em vez do erro cru do Postgres.
  const totalLiquido = itens.reduce((acc, i) => acc + (i.preco - i.desconto) * i.quantidade, 0)
  const rateio = validarRateio(totalLiquido, pagamentos)
  if (!rateio.ok) return { erro: rateio.erro }

  const supabase = await criarClienteServidor()

  const { data, error } = await supabase.rpc('registrar_venda', {
    p_itens: itens.map((i) => ({
      item_id: i.itemId,
      quantidade: i.quantidade,
      preco_unitario: i.preco,
      desconto_unitario: i.desconto,
    })),
    p_pagamentos: pagamentos.map((p) => ({
      forma: p.forma,
      valor: p.valor,
      cliente_id: p.clienteId ?? null,
    })),
  })

  if (error) {
    console.error('finalizarVenda:', error.code, error.message)
    // 23514 = check_violation. O CHECK saldo >= 0 é a única constraint que uma
    // venda normal alcança, e o código é confiável onde o texto da mensagem não é.
    const semEstoque = error.code === '23514' || error.message.includes('saldo')
    return {
      erro: semEstoque
        ? 'Estoque insuficiente para esta venda.'
        : 'Não foi possível registrar a venda.',
    }
  }

  revalidatePath('/')
  revalidatePath('/estoque')
  revalidatePath('/historico')
  revalidatePath('/fiado')
  return { vendaId: data as string }
}

export type VendaDoDia = {
  id: string
  hora: string
  total: number
  desconto: number
  /** Uma venda pode ter mais de uma: "dinheiro + fiado". */
  formasPagamento: string[]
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

  if (error) console.error('listarVendasDoDia:', error.message)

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

/** Igual a `listarVendasDoDia`, mas o mês inteiro (AAAA-MM-01), com `dia` (AAAA-MM-DD) para agrupar na tela. */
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

  if (error) console.error('listarVendasDoMes:', error.message)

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
