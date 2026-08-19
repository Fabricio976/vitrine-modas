import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, criarItemDeTeste, novoRegistro, limparRegistro,
  type RegistroDeTeste,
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
  if (saldo > 0) {
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: saldo, p_tipo: 'entrada_manual',
    })
  }
  return itemId
}

const umItem = (itemId: string, preco: number) => [
  { item_id: itemId, quantidade: 1, preco_unitario: preco, desconto_unitario: 0 },
]

describe('venda online — a regra de saldo nao mudou', () => {
  it('continua recusando venda sem estoque', async () => {
    const itemId = await itemComSaldo(100, 0)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('estoque insuficiente')
  })

  it('nao deixa o saldo negativo pelo caminho normal', async () => {
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 200 }],
    })
    const { data } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(data!.saldo).toBe(1)
  })
})

describe('venda offline', () => {
  it('grava com o id gerado no celular', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()

    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId,
      p_criado_em: '2026-08-17T21:00:00Z',
      p_origem: 'offline',
    })
    expect(error).toBeNull()
    expect(data).toBe(meuId)
  })

  it('guarda a hora da venda, nao a hora do envio', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()
    const quandoVendeu = '2026-08-16T14:32:00Z'

    await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId, p_criado_em: quandoVendeu, p_origem: 'offline',
    })

    const { data } = await supabase.from('vendas').select('criado_em').eq('id', meuId).single()
    expect(new Date(data!.criado_em as string).toISOString()).toBe(new Date(quandoVendeu).toISOString())
  })

  it('reenviar a mesma venda nao duplica nem baixa o estoque de novo', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()
    const args = {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId, p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    }

    await supabase.rpc('registrar_venda', args)
    const { data: repetida, error } = await supabase.rpc('registrar_venda', args)

    expect(error).toBeNull()
    expect(repetida).toBe(meuId)

    const { data: item } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(4) // baixou uma vez so

    const { count } = await supabase
      .from('venda_itens').select('*', { count: 'exact', head: true }).eq('venda_id', meuId)
    expect(count).toBe(1)
  })

  it('aceita venda que passa do estoque e deixa o saldo negativo', async () => {
    // A peca ja saiu da loja e o dinheiro entrou. O banco recusar nao desfaz isso.
    const itemId = await itemComSaldo(100, 1)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })
    expect(error).toBeNull()

    const { data } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(data!.saldo).toBe(-2)
  })

  it('o razao continua fechando mesmo com saldo negativo', async () => {
    // A venda offline pode carregar um criado_em retroativo (a hora real da
    // venda), que fica mais antigo que movimentos gravados depois dela em
    // ordem de execucao. Por isso a invariante nao pode depender de ordenar
    // por criado_em — soma de TODOS os deltas contra o saldo atual do item
    // vale sempre, porque cada delta foi aplicado atomicamente na sua vez.
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    const { data: movs } = await supabase
      .from('movimentos_estoque').select('quantidade').eq('item_id', itemId)

    const soma = (movs ?? []).reduce((a, m) => a + Number(m.quantidade), 0)
    expect(item!.saldo).toBe(soma)
    expect(item!.saldo).toBe(-2)
  })

  it('a peca de saldo negativo aparece na lista de conferir', async () => {
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })

    const { data } = await supabase
      .from('vw_estoque_negativo').select('item_id, saldo').eq('item_id', itemId).single()
    expect(Number(data!.saldo)).toBe(-2)
  })

  it('recusa origem desconhecida — ninguem burla o saldo escrevendo qualquer coisa', async () => {
    const itemId = await itemComSaldo(100, 0)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'sei_la',
    })
    expect(error).not.toBeNull()
  })
})
