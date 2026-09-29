import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado, criarItemDeTeste, novoRegistro, limparRegistro, ok } from './setup'

describe('registrar_venda', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('baixa o estoque e totaliza a venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 89.9)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 3, p_tipo: 'entrada_manual', p_custo_unitario: 40,
    }))

    const { data: vendaId, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 179.8 }],
    })

    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(1)

    const { data: venda } = await supabase
      .from('vendas').select('*').eq('id', vendaId).single()
    expect(Number(venda!.total_bruto)).toBe(179.8)
    expect(Number(venda!.total_liquido)).toBe(179.8)

    const { data: pagamento } = await supabase
      .from('venda_pagamentos').select('forma').eq('venda_id', vendaId).single()
    expect(pagamento!.forma).toBe('pix')
  })

  it('registra o desconto separadamente do preço', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 89.9)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    }))

    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 9.9 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 80 }],
    }))

    const { data: venda } = await supabase
      .from('vendas').select('*').eq('id', vendaId).single()

    expect(Number(venda!.total_bruto)).toBe(89.9)
    expect(Number(venda!.desconto_total)).toBe(9.9)
    expect(Number(venda!.total_liquido)).toBe(80)
  })

  it('congela o custo no item da venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual', p_custo_unitario: 40,
    }))

    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'cartao', valor: 89.9 }],
    }))

    const { data: linha } = await supabase
      .from('venda_itens').select('custo_unitario').eq('venda_id', vendaId).single()

    expect(Number(linha!.custo_unitario)).toBe(40)
  })

  it('recusa venda acima do saldo e não deixa rastro', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    }))

    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 5, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 449.5 }],
    })

    expect(error?.message).toContain('estoque insuficiente')

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(1)

    const { count: movimentos } = await supabase
      .from('movimentos_estoque')
      .select('*', { count: 'exact', head: true })
      .eq('item_id', itemId).eq('tipo', 'venda')
    expect(movimentos).toBe(0)

    // A venda em si também tem que ter sumido: a RPC insere em `vendas` antes de
    // tocar no saldo, então uma venda órfã aqui significaria rollback parcial.
    const { count: linhasDeVenda } = await supabase
      .from('venda_itens')
      .select('*', { count: 'exact', head: true })
      .eq('item_id', itemId)
    expect(linhasDeVenda).toBe(0)
  })

  it('recusa desconto maior que o preço', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    }))

    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 100 }],
      p_pagamentos: [{ forma: 'pix', valor: 89.9 }],
    })

    expect(error?.message).toContain('desconto maior que o preco')
  })
})

describe('estornar_venda', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('devolve o estoque e marca a venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual',
    }))
    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 179.8 }],
    }))

    const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(2)

    const { data: venda } = await supabase
      .from('vendas').select('status').eq('id', vendaId).single()
    expect(venda!.status).toBe('estornada')
  })

  it('recusa estornar duas vezes', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    }))
    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 89.9 }],
    }))

    await ok(supabase.rpc('estornar_venda', { p_venda_id: vendaId }))
    const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })

    expect(error?.message).toContain('venda ja estornada')
  })
})

describe('invariante do ledger', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('saldo do item é sempre a soma dos seus movimentos', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 10, p_tipo: 'inventario_inicial',
    }))
    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 269.7 }],
    }))
    await ok(supabase.rpc('estornar_venda', { p_venda_id: vendaId }))
    await ok(supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 8, p_motivo: 'contagem física',
    }))
    // Tentativa que deve falhar: não pode entrar na conta.
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 99, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'pix', valor: 8900.1 }],
    })
    expect(error?.message).toContain('estoque insuficiente')

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    const { data: movimentos } = await supabase
      .from('movimentos_estoque').select('quantidade').eq('item_id', itemId)

    expect(movimentos).toHaveLength(4)
    const soma = (movimentos ?? []).reduce((t, m) => t + (m.quantidade as number), 0)
    expect(item!.saldo).toBe(soma)
    expect(item!.saldo).toBe(8)
  })
})