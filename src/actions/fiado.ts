'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { dataNaLoja } from '@/lib/data'

export type Devedor = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
  desde: string | null
  dias: number
}

/**
 * Quem está devendo, da dívida MAIS ANTIGA para a mais nova
 * 
 * Dívida velha é a que costuma virar prejuízo.
 */
export async function listarDevedores(): Promise<Devedor[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_saldo_cliente')
    .select('id, nome, telefone, saldo, desde')
    .gt('saldo', 0)
    .order('desde', { ascending: true })

  if (error) {
    console.error('listarDevedores:', error.message)
    throw new Error('Não foi possível carregar quem está devendo.')
  }

  const hoje = Date.now()
  return (data ?? []).map((c) => {
    const desde = (c.desde as string | null) ?? null
    return {
      id: c.id as string,
      nome: c.nome as string,
      telefone: (c.telefone as string | null) ?? null,
      saldo: Number(c.saldo),
      desde: desde ? dataNaLoja(new Date(desde)) : null,
      dias: desde ? Math.floor((hoje - new Date(desde).getTime()) / 86_400_000) : 0,
    }
  })
}

export type LancamentoFiado = {
  data: string
  descricao: string
  detalhe: string
  valor: number
  abate: boolean // true = pagamento (abate a dívida); false = compra (soma). 
}

export async function extratoDoCliente(clienteId: string): Promise<LancamentoFiado[]> {
  const supabase = await criarClienteServidor()

  const [compras, pagamentos] = await Promise.all([
    supabase
      .from('venda_pagamentos')
      .select(`
        valor,
        vendas!inner(
          criado_em, status,
          venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
        )
      `)
      .eq('cliente_id', clienteId)
      .eq('forma', 'fiado')
      .eq('vendas.status', 'concluida'),
    supabase
      .from('pagamentos_fiado')
      .select('valor, forma, criado_em, observacao')
      .eq('cliente_id', clienteId),
  ])

  if (compras.error) {
    console.error('extratoDoCliente/compras:', compras.error.message)
    throw new Error('Não foi possível carregar o extrato do cliente.')
  }
  if (pagamentos.error) {
    console.error('extratoDoCliente/pagamentos:', pagamentos.error.message)
    throw new Error('Não foi possível carregar o extrato do cliente.')
  }

  type CompraBruta = {
    valor: number
    vendas: {
      criado_em: string
      venda_itens: {
        quantidade: number
        itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
      }[]
    }
  }

  const linhas: (LancamentoFiado & { ordem: number })[] = []

  for (const c of ((compras.data ?? []) as unknown as CompraBruta[])) {
    const pecas = c.vendas.venda_itens
      .map((i) =>
        `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
      )
      .join(', ')
    linhas.push({
      ordem: new Date(c.vendas.criado_em).getTime(),
      data: dataNaLoja(new Date(c.vendas.criado_em)),
      descricao: 'Levou fiado',
      detalhe: pecas,
      valor: Number(c.valor),
      abate: false,
    })
  }

  for (const p of (pagamentos.data ?? [])) {
    linhas.push({
      ordem: new Date(p.criado_em as string).getTime(),
      data: dataNaLoja(new Date(p.criado_em as string)),
      descricao: `Pagou em ${p.forma}`,
      detalhe: (p.observacao as string | null) ?? 'abateu da dívida',
      valor: Number(p.valor),
      abate: true,
    })
  }

  // Mais recente primeiro: é o que a pessoa no balcão quer conferir.
  linhas.sort((a, b) => b.ordem - a.ordem)
  return linhas.map((l) => ({ data: l.data, descricao: l.descricao, detalhe: l.detalhe, valor: l.valor, abate: l.abate }))
}

export async function receberPagamento(
  clienteId: string,
  valor: number,
  forma: 'pix' | 'dinheiro' | 'cartao',
  observacao: string,
): Promise<{ erro?: string }> {
  if (!(valor > 0)) return { erro: 'Digite quanto a pessoa está pagando.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('receber_pagamento_fiado', {
    p_cliente_id: clienteId,
    p_valor: valor,
    p_forma: forma,
    p_observacao: observacao.trim() || null,
  })

  if (error) {
    console.error('receberPagamento:', error.message)
    return {
      erro: error.message.includes('maior que a divida')
        ? 'O valor é maior do que a pessoa deve. Confira o saldo.'
        : 'Não foi possível registrar o pagamento.',
    }
  }

  revalidatePath('/mais/fiado')
  revalidatePath(`/mais/fiado/${clienteId}`)
  revalidatePath('/')
  return {}
}
