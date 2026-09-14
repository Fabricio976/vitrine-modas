import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { inicioDoMesNaLoja } from '@/lib/data'
import {
  clienteAutenticado, clienteAdmin, criarItemDeTeste, criarClienteDeTeste,
  novoRegistro, limparRegistro, type RegistroDeTeste,
} from './setup'

let supabase: SupabaseClient
let registro: RegistroDeTeste

beforeAll(async () => {
  supabase = await clienteAutenticado()
  registro = novoRegistro()
})

afterAll(async () => {
  await limparRegistro(supabase, registro)
})

async function itemComSaldo(preco: number, saldo: number) {
  const { itemId } = await criarItemDeTeste(supabase, registro, preco)
  await supabase.rpc('dar_entrada', {
    p_item_id: itemId, p_quantidade: saldo, p_tipo: 'entrada_manual',
  })
  return itemId
}

// O mes inteiro da loja passa por vw_vendas_mes, e os outros testes tambem
// vendem. Por isso toda asserção aqui é sobre o DELTA em volta da operação,
// nunca sobre o valor absoluto do mês.
async function mesAtual() {
  const { data, error } = await supabase
    .from('vw_vendas_mes')
    .select('receita_liquida, pecas')
    .eq('mes', inicioDoMesNaLoja())
    .maybeSingle()
  if (error) throw new Error(`Falha ao ler vw_vendas_mes: ${error.message}`)
  return {
    receita: Number(data?.receita_liquida ?? 0),
    pecas: Number(data?.pecas ?? 0),
  }
}

describe('fiado so vira receita quando o cliente paga', () => {
  it('venda 100% fiado nao mexe na receita, mas conta a peca que saiu', async () => {
    const itemId = await itemComSaldo(150, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    const antes = await mesAtual()

    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 150, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 300, cliente_id: clienteId }],
    })
    expect(error).toBeNull()

    const depois = await mesAtual()
    expect(depois.receita).toBeCloseTo(antes.receita, 2)
    // A peca saiu da arara mesmo sem pagamento: contagem e fato de estoque.
    expect(depois.pecas).toBe(antes.pecas + 2)
  })

  it('pagamento parcial entra na receita proporcional, sem mover as pecas', async () => {
    const itemId = await itemComSaldo(150, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 150, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 300, cliente_id: clienteId }],
    })

    const antes = await mesAtual()
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 75, p_forma: 'pix', p_observacao: null,
    })
    expect(error).toBeNull()

    const depois = await mesAtual()
    expect(depois.receita).toBeCloseTo(antes.receita + 75, 2)
    expect(depois.pecas).toBe(antes.pecas)
  })

  it('a RPC recusa receber mais do que a divida', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    })

    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 500, p_forma: 'pix', p_observacao: null,
    })
    expect(error?.message).toContain('maior que a divida')
  })

  // Defesa em profundidade: a RPC acima e o guarda de verdade, mas a tabela so
  // valida `valor > 0`. Se um pagamento a maior entrar por fora dela (correcao
  // no Studio, importacao), a receita nao pode inflar junto — ela para na
  // divida, e quem denuncia a sobra e o saldo negativo do cliente.
  it('pagamento a maior gravado por fora nao infla a receita', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    })

    const antes = await mesAtual()
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await clienteAdmin()
      .from('pagamentos_fiado')
      .insert({ cliente_id: clienteId, valor: 500, forma: 'pix', usuario_id: user!.id })
    expect(error).toBeNull()

    const depois = await mesAtual()
    expect(depois.receita).toBeCloseTo(antes.receita + 100, 2)

    const { data: saldo } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(saldo!.saldo)).toBeCloseTo(-400, 2)
  })

  it('FIFO: o pagamento quita a divida mais antiga primeiro', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const { data: antiga } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
      p_criado_em: '2026-01-10T12:00:00-03:00',
    })
    const { data: recente } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
      p_criado_em: '2026-02-10T12:00:00-03:00',
    })

    const { error: erroPag } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 100, p_forma: 'pix', p_observacao: null,
    })
    expect(erroPag).toBeNull()

    const { data: quitado } = await supabase
      .from('vw_fiado_quitado').select('venda_id, valor').eq('cliente_id', clienteId)

    expect(quitado).toHaveLength(1)
    expect(quitado![0].venda_id).toBe(antiga)
    expect(quitado![0].venda_id).not.toBe(recente)
    expect(Number(quitado![0].valor)).toBeCloseTo(100, 2)
  })

  // Consequência inevitável de derivar o FIFO: a dívida estornada sai da fila,
  // e o dinheiro que o cliente já tinha pago passa a quitar a outra compra.
  // Isso move receita de um mês para outro sem ninguém pedir. O teste existe
  // para fixar o comportamento — se ele quebrar, foi mudança de regra, não bug.
  it('estornar a venda paga realoca o pagamento para a outra divida', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const { data: antiga } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
      p_criado_em: '2026-03-10T12:00:00-03:00',
    })
    const { data: recente } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
      p_criado_em: '2026-04-10T12:00:00-03:00',
    })

    await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 100, p_forma: 'pix', p_observacao: null,
    })

    const { data: antesDoEstorno } = await supabase
      .from('vw_fiado_quitado').select('venda_id').eq('cliente_id', clienteId)
    expect(antesDoEstorno![0].venda_id).toBe(antiga)

    const { error } = await supabase.rpc('estornar_venda', { p_venda_id: antiga })
    expect(error).toBeNull()

    const { data: depoisDoEstorno } = await supabase
      .from('vw_fiado_quitado').select('venda_id, valor').eq('cliente_id', clienteId)
    expect(depoisDoEstorno).toHaveLength(1)
    expect(depoisDoEstorno![0].venda_id).toBe(recente)
    expect(Number(depoisDoEstorno![0].valor)).toBeCloseTo(100, 2)
  })
})

describe('venda de graca (desconto de 100%)', () => {
  it('registra sem forma de pagamento e nao soma receita', async () => {
    const itemId = await itemComSaldo(100, 5)
    const antes = await mesAtual()

    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 100 }],
      p_pagamentos: [],
    })
    expect(error).toBeNull()
    expect(data).toBeTruthy()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('id').eq('venda_id', data)
    expect(pags).toHaveLength(0)

    const depois = await mesAtual()
    expect(depois.receita).toBeCloseTo(antes.receita, 2)
    // A peca saiu, entao ela conta — de graca ou nao.
    expect(depois.pecas).toBe(antes.pecas + 1)
  })

  it('recusa forma de pagamento numa venda de total zero', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 100 }],
      p_pagamentos: [{ forma: 'avista', valor: 10 }],
    })
    expect(error?.message).toContain('venda de graca nao tem forma de pagamento')
  })

  it('continua exigindo pagamento quando o total nao e zero', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [],
    })
    expect(error?.message).toContain('venda sem forma de pagamento')
  })
})
