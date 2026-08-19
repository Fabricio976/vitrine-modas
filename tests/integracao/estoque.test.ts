import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado, criarItemDeTeste, novoRegistro, limparRegistro } from './setup'

describe('dar_entrada', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('soma ao saldo e grava o movimento', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    const { data: saldo, error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId,
      p_quantidade: 3,
      p_tipo: 'inventario_inicial',
    })

    expect(error).toBeNull()
    expect(saldo).toBe(3)

    const { data: movimentos } = await supabase
      .from('movimentos_estoque').select('*').eq('item_id', itemId)

    expect(movimentos).toHaveLength(1)
    expect(movimentos![0].tipo).toBe('inventario_inicial')
    expect(movimentos![0].quantidade).toBe(3)
    expect(movimentos![0].saldo_apos).toBe(3)
  })

  it('calcula custo médio ponderado entre duas entradas', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 10,
    })
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 20,
    })

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio, saldo').eq('id', itemId).single()

    expect(item!.saldo).toBe(4)
    expect(Number(item!.custo_medio)).toBe(15)
  })

  it('recusa quantidade zero ou negativa', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    const { error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 0, p_tipo: 'entrada_manual',
    })

    expect(error).not.toBeNull()
  })

  it('recusa tipo de entrada que não é entrada', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    const { error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'venda',
    })

    expect(error).not.toBeNull()
  })
})

describe('ajustar_saldo', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('corrige o saldo e registra o motivo', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    })

    const { data: novoSaldo, error } = await supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 3, p_motivo: 'contagem física',
    })

    expect(error).toBeNull()
    expect(novoSaldo).toBe(3)

    const { data: ajuste } = await supabase
      .from('movimentos_estoque').select('*').eq('item_id', itemId).eq('tipo', 'ajuste').single()

    expect(ajuste!.quantidade).toBe(-2)
    expect(ajuste!.motivo).toBe('contagem física')
  })

  it('exige motivo', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    const { error } = await supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 1, p_motivo: '   ',
    })

    expect(error).not.toBeNull()
  })

  it('não grava movimento quando o saldo não muda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'inventario_inicial',
    })

    await supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 2, p_motivo: 'confirmação da contagem',
    })

    const { count } = await supabase
      .from('movimentos_estoque')
      .select('*', { count: 'exact', head: true })
      .eq('item_id', itemId).eq('tipo', 'ajuste')

    expect(count).toBe(0)
  })
})
