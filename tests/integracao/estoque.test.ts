import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, clienteAdmin, criarItemDeTeste, novoRegistro, limparRegistro,
  criarMarcaETipo, ok,
} from './setup'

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

    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 10,
    }))
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 20,
    }))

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

    expect(error?.message).toContain('quantidade deve ser positiva')
  })

  it('recusa tipo de entrada que não é entrada', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)

    const { error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'venda',
    })

    expect(error?.message).toContain('tipo de entrada invalido')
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
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    }))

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

    expect(error?.message).toContain('motivo do ajuste e obrigatorio')
  })

  it('não grava movimento quando o saldo não muda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'inventario_inicial',
    }))

    await ok(supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 2, p_motivo: 'confirmação da contagem',
    }))

    const { count } = await supabase
      .from('movimentos_estoque')
      .select('*', { count: 'exact', head: true })
      .eq('item_id', itemId).eq('tipo', 'ajuste')

    expect(count).toBe(0)
  })
})

describe('editar_item_estoque', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()
  let marcaId: string
  let tipoId: string

  beforeAll(async () => {
    supabase = await clienteAutenticado()
    const criado = await criarMarcaETipo(supabase, registro)
    marcaId = criado.marcaId
    tipoId = criado.tipoId
  })

  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('funde com a linha viva em vez de recusar', async () => {
    // O bug antigo: mudar o preço do G para um preço que outra peça G já usa
    // devolvia 23505 e não havia saída pela interface.
    const admin = clienteAdmin()
    const alvo = await ok(admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: 'G', preco_venda: 95, saldo: 3, custo_medio: 40,
    }).select('id').single())
    const ocupante = await ok(admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: 'G', preco_venda: 89, saldo: 2, custo_medio: 50,
    }).select('id').single())
    registro.itens.push(alvo.id, ocupante.id)
    await ok(admin.from('codigos_identificacao').insert({ item_id: ocupante.id, codigo: 'FUNDE-1' }))

    const { error } = await supabase.rpc('editar_item_estoque', {
      p_item_id: alvo!.id, p_marca_id: marcaId, p_tipo_id: tipoId,
      p_tamanho: 'G', p_preco: 89,
    })
    expect(error).toBeNull()

    const { data: sobrevivente } = await admin
      .from('itens_estoque').select('saldo, preco_venda, custo_medio').eq('id', alvo!.id).single()
    expect(sobrevivente!.saldo).toBe(5)
    expect(Number(sobrevivente!.preco_venda)).toBe(89)
    // média ponderada: (40*3 + 50*2) / 5
    expect(Number(sobrevivente!.custo_medio)).toBeCloseTo(44, 3)

    const { data: sumiu } = await admin
      .from('itens_estoque').select('id').eq('id', ocupante!.id).maybeSingle()
    expect(sumiu).toBeNull()

    const { data: codigos } = await admin
      .from('codigos_identificacao').select('codigo').eq('item_id', alvo!.id)
    expect(codigos!.map((c) => c.codigo)).toEqual(['FUNDE-1'])
  })

  // O log do assistente referencia a peça sem cascade: antes, absorver uma peça
  // que ele tinha excluído estourava a FK e a edição não saía de jeito nenhum.
  it('absorve peça excluída pelo assistente, e a exclusão perde o desfazer', async () => {
    const admin = clienteAdmin()
    const excluida = await ok(admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: 'M', preco_venda: 70, saldo: 2,
    }).select('id').single())
    const editada = await ok(admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: 'M', preco_venda: 80, saldo: 1,
    }).select('id').single())
    registro.itens.push(excluida.id, editada.id)

    const operacaoId = await ok(supabase.rpc('aplicar_exclusao_assistente', {
      p_item_ids: [excluida.id], p_pedido: 'apaga essa peça', p_resumo: '1 peça',
    }), 'Exclusão pelo assistente')

    const { error } = await supabase.rpc('editar_item_estoque', {
      p_item_id: editada.id, p_marca_id: marcaId, p_tipo_id: tipoId, p_tamanho: 'M', p_preco: 70,
    })
    expect(error).toBeNull()

    const log = await ok(admin.from('operacoes_assistente_itens').select('item_id').eq('operacao_id', operacaoId))
    expect(log.length).toBeGreaterThan(0)
    expect(log.every((l) => l.item_id === editada.id)).toBe(true)

    const { error: erroDesfazer } = await supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId })
    expect(erroDesfazer?.message).toMatch(/nao pode ser desfeita/)
  })
})

describe('RPCs por peça', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()
  let marcaId: string
  let tipoId: string

  beforeAll(async () => {
    supabase = await clienteAutenticado()
    const criado = await criarMarcaETipo(supabase, registro)
    marcaId = criado.marcaId
    tipoId = criado.tipoId
  })

  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('ajustar_saldos corrige vários tamanhos e não move os que não mudaram', async () => {
    const admin = clienteAdmin()
    const criar = async (tamanho: string, saldo: number) => {
      const { data } = await admin.from('itens_estoque').insert({
        marca_id: marcaId, tipo_id: tipoId, tamanho, preco_venda: 60, saldo,
      }).select('id').single()
      registro.itens.push(data!.id)
      return data!.id as string
    }
    const p = await criar('P', 6)
    const m = await criar('M', 4)

    const { error } = await supabase.rpc('ajustar_saldos', {
      p_ajustes: [{ item_id: p, novo_saldo: 5 }, { item_id: m, novo_saldo: 4 }],
      p_motivo: 'Correção de saldo',
    })
    expect(error).toBeNull()

    const { data: linhaP } = await admin.from('itens_estoque').select('saldo').eq('id', p).single()
    expect(linhaP!.saldo).toBe(5)

    const { count: movimentosM } = await admin
      .from('movimentos_estoque').select('*', { count: 'exact', head: true }).eq('item_id', m)
    expect(movimentosM).toBe(0)
  })

  it('ajustar_saldos com zero tira o tamanho do cadastro, e repor traz a mesma linha de volta', async () => {
    const admin = clienteAdmin()
    const { data: item } = await admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: 'XG', preco_venda: 60, saldo: 2,
    }).select('id').single()
    registro.itens.push(item!.id)

    await ok(supabase.rpc('ajustar_saldos', {
      p_ajustes: [{ item_id: item!.id, novo_saldo: 0 }], p_motivo: 'Correção de saldo',
    }))

    const { data: depois } = await admin
      .from('itens_estoque').select('saldo, ativo').eq('id', item!.id).single()
    expect(depois!.saldo).toBe(0)
    expect(depois!.ativo).toBe(false)

    const reposto = await ok(supabase.rpc('entrada_manual_item', {
      p_marca_id: marcaId, p_tipo_id: tipoId, p_tamanho: 'XG',
      p_preco: 60, p_custo: null, p_quantidade: 3,
    }))
    expect(reposto).toBe(item!.id)

    const { data: reativado } = await admin
      .from('itens_estoque').select('saldo, ativo').eq('id', item!.id).single()
    expect(reativado!.ativo).toBe(true)
    expect(reativado!.saldo).toBe(3)
  })

  it('editar_peca aplica o preço novo a todos os tamanhos', async () => {
    const admin = clienteAdmin()
    const criar = async (tamanho: string) => {
      const { data } = await admin.from('itens_estoque').insert({
        marca_id: marcaId, tipo_id: tipoId, tamanho, preco_venda: 120, saldo: 1,
      }).select('id').single()
      registro.itens.push(data!.id)
      return data!.id as string
    }
    const ids = [await criar('PP'), await criar('P')]

    const { error } = await supabase.rpc('editar_peca', {
      p_item_ids: ids, p_marca_id: marcaId, p_tipo_id: tipoId, p_preco: 110,
    })
    expect(error).toBeNull()

    const { data: linhas } = await admin
      .from('itens_estoque').select('preco_venda').in('id', ids)
    expect(linhas!.every((l) => Number(l.preco_venda) === 110)).toBe(true)
  })

  it('excluir_peca desativa todos os tamanhos', async () => {
    const admin = clienteAdmin()
    const criar = async (tamanho: string) => {
      const { data } = await admin.from('itens_estoque').insert({
        marca_id: marcaId, tipo_id: tipoId, tamanho, preco_venda: 130, saldo: 2,
      }).select('id').single()
      registro.itens.push(data!.id)
      return data!.id as string
    }
    const ids = [await criar('G'), await criar('GG')]

    const { error } = await supabase.rpc('excluir_peca', { p_item_ids: ids })
    expect(error).toBeNull()

    const { data: linhas } = await admin
      .from('itens_estoque').select('saldo, ativo').in('id', ids)
    expect(linhas!.every((l) => l.ativo === false && l.saldo === 0)).toBe(true)
  })
})
