import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, criarItemDeTeste, novoRegistro, limparRegistro, registrarItensDaMarca, ok,
} from './setup'

describe('aplicar_edicao_cadastro_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('aplica a edição e grava o valor anterior de cada campo', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro, 89.9)

    const { data: operacaoId, error } = await supabase.rpc(
      'aplicar_edicao_cadastro_assistente',
      {
        p_itens: [{
          item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 129.9,
          marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 89.9,
        }],
        p_pedido: 'sobe o preço dessa peça para 129,90',
        p_resumo: '1 peça de R$ 89,90 para R$ 129,90',
      },
    )

    expect(error).toBeNull()
    expect(operacaoId).toBeTruthy()

    const { data: item } = await supabase
      .from('itens_estoque').select('preco_venda').eq('id', itemId).single()
    expect(Number(item!.preco_venda)).toBe(129.9)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens')
      .select('campo, valor_anterior, valor_novo')
      .eq('operacao_id', operacaoId).eq('campo', 'preco_venda').single()

    expect(Number(log!.valor_anterior)).toBe(89.9)
    expect(Number(log!.valor_novo)).toBe(129.9)
  })

  it('recusa a operação inteira quando um item mudou desde a proposta', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro, 59.9)

    // Alguém editou o preço depois que a proposta foi montada.
    await ok(supabase.rpc('editar_item_estoque', {
      p_item_id: itemId, p_marca_id: marcaId, p_tipo_id: tipoId,
      p_tamanho: 'M', p_preco: 69.9,
    }))

    const { error } = await supabase.rpc('aplicar_edicao_cadastro_assistente', {
      p_itens: [{
        item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 99.9,
        marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 59.9,
      }],
      p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('mudou desde a proposta')

    const { data: item } = await supabase
      .from('itens_estoque').select('preco_venda').eq('id', itemId).single()
    expect(Number(item!.preco_venda)).toBe(69.9) // nada aplicado
  })

  it('recusa acima do teto de 50 itens', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro)
    const itens = Array.from({ length: 51 }, () => ({
      item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 10,
      marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 89.9,
    }))

    const { error } = await supabase.rpc('aplicar_edicao_cadastro_assistente', {
      p_itens: itens, p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('teto')
  })

  // A fusão acontece na direção OPOSTA à intuição: editar_item_estoque absorve
  // a linha que ocupa a combinação alvo DENTRO do item editado, que sobrevive
  // ativo. Por isso detectar fusão olhando o `ativo` do item editado não
  // funcionaria — a checagem tem que ser antes, procurando a linha ocupante.
  it('marca a operação como não reversível quando a edição funde duas peças', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro, 45)

    // Segunda peça, mesma marca/tipo/tamanho, preço diferente: passar o item
    // acima para 55 vai colidir com ela.
    const ocupante = await ok(supabase.rpc('entrada_manual_item', {
      p_marca_id: marcaId, p_tipo_id: tipoId, p_tamanho: 'M',
      p_preco: 55, p_quantidade: 1, p_custo: null, p_tipo: 'entrada_manual',
    }))
    registro.itens.push(ocupante as string)

    const { data: operacaoId, error } = await supabase.rpc(
      'aplicar_edicao_cadastro_assistente',
      {
        p_itens: [{
          item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 55,
          marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 45,
        }],
        p_pedido: 'passa essa peça para 55', p_resumo: '1 peça',
      },
    )

    expect(error).toBeNull()

    const { data: op } = await supabase
      .from('operacoes_assistente').select('reversivel').eq('id', operacaoId).single()
    expect(op!.reversivel).toBe(false)
  })
})

describe('aplicar_ajuste_saldo_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('ajusta o saldo e grava anterior e novo', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    }))

    const { data: operacaoId, error } = await supabase.rpc('aplicar_ajuste_saldo_assistente', {
      p_itens: [{ item_id: itemId, novo_saldo: 8, saldo_visto: 5 }],
      p_pedido: 'chegaram mais 3', p_resumo: '5 → 8',
    })

    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(8)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens')
      .select('valor_anterior, valor_novo')
      .eq('operacao_id', operacaoId).eq('campo', 'saldo').single()
    expect(Number(log!.valor_anterior)).toBe(5)
    expect(Number(log!.valor_novo)).toBe(8)
  })

  it('recusa quando o saldo mudou desde a proposta', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 4, p_tipo: 'inventario_inicial',
    }))

    const { error } = await supabase.rpc('aplicar_ajuste_saldo_assistente', {
      p_itens: [{ item_id: itemId, novo_saldo: 9, saldo_visto: 2 }],
      p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('mudou desde a proposta')

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(4) // nada aplicado
  })
})

describe('aplicar_exclusao_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('desativa a peça e guarda o saldo que ela tinha', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 6, p_tipo: 'inventario_inicial',
    }))

    const { data: operacaoId, error } = await supabase.rpc('aplicar_exclusao_assistente', {
      p_item_ids: [itemId], p_pedido: 'apaga essa peça', p_resumo: '1 peça',
    })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('ativo').eq('id', itemId).single()
    expect(item!.ativo).toBe(false)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens')
      .select('valor_anterior')
      .eq('operacao_id', operacaoId).eq('campo', 'saldo').single()
    expect(Number(log!.valor_anterior)).toBe(6)
  })
})

describe('aplicar_entrada_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('cria a peça e registra o id criado no log', async () => {
    const { marcaId, tipoId } = await criarItemDeTeste(supabase, registro)

    const { data: operacaoId, error } = await supabase.rpc('aplicar_entrada_assistente', {
      p_itens: [{
        marca_id: marcaId, tipo_id: tipoId, tamanho: 'GG',
        preco: 119.9, quantidade: 4, custo: null,
      }],
      p_pedido: 'chegaram 4 GG', p_resumo: '4 peças',
    })
    expect(error).toBeNull()
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens')
      .select('item_id, valor_anterior, valor_novo')
      .eq('operacao_id', operacaoId).eq('campo', 'criado').single()

    expect(log!.valor_anterior).toBeNull()

    const { data: criado } = await supabase
      .from('itens_estoque').select('saldo, tamanho').eq('id', log!.item_id).single()
    expect(criado!.saldo).toBe(4)
    expect(criado!.tamanho).toBe('GG')
  })
})

describe('aplicar_distribuicao_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('distribui e marca a operação como não reversível', async () => {
    const { itemId, marcaId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    }))

    const { data: operacaoId, error } = await supabase.rpc('aplicar_distribuicao_assistente', {
      p_item_id: itemId,
      p_distribuicao: [{ tamanho: 'P', quantidade: 2 }, { tamanho: 'G', quantidade: 3 }],
      p_pedido: '2 P e 3 G', p_resumo: '5 peças',
    })
    expect(error).toBeNull()
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: op } = await supabase
      .from('operacoes_assistente').select('reversivel').eq('id', operacaoId).single()
    expect(op!.reversivel).toBe(false)
  })
})

describe('desfazer_operacao_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('restaura o preço anterior e marca a operação como desfeita', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro, 79.9)
    const operacaoId = await ok(supabase.rpc('aplicar_edicao_cadastro_assistente', {
      p_itens: [{
        item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 149.9,
        marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 79.9,
      }],
      p_pedido: 'sobe para 149,90', p_resumo: '1 peça',
    }))

    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('preco_venda').eq('id', itemId).single()
    expect(Number(item!.preco_venda)).toBe(79.9)

    const { data: op } = await supabase
      .from('operacoes_assistente').select('desfeita_em').eq('id', operacaoId).single()
    expect(op!.desfeita_em).not.toBeNull()
  })

  // O teste que justifica a regra: desfazer saldo pelo VALOR anterior
  // ressuscitaria as peças vendidas no meio do caminho.
  it('desfaz saldo pelo delta, preservando venda ocorrida no meio', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    }))

    // assistente sobe 5 → 12 (delta +7)
    const operacaoId = await ok(supabase.rpc('aplicar_ajuste_saldo_assistente', {
      p_itens: [{ item_id: itemId, novo_saldo: 12, saldo_visto: 5 }],
      p_pedido: 'chegaram 7', p_resumo: '5 → 12',
    }))

    // venda de 2 no meio: saldo vai a 10
    await ok(supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 10, p_motivo: 'Venda no balcão',
    }))

    await ok(supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId }))

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    // 10 − 7 = 3, e NÃO 5 (que ressuscitaria as 2 peças vendidas)
    expect(item!.saldo).toBe(3)
  })

  it('reativa a peça excluída com o saldo que ela tinha', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 6, p_tipo: 'inventario_inicial',
    }))

    const operacaoId = await ok(supabase.rpc('aplicar_exclusao_assistente', {
      p_item_ids: [itemId], p_pedido: 'apaga', p_resumo: '1 peça',
    }))

    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('ativo, saldo').eq('id', itemId).single()
    expect(item!.ativo).toBe(true)
    expect(item!.saldo).toBe(6)
  })

  it('exclui a peça que a entrada criou', async () => {
    const { marcaId, tipoId } = await criarItemDeTeste(supabase, registro)
    const operacaoId = await ok(supabase.rpc('aplicar_entrada_assistente', {
      p_itens: [{
        marca_id: marcaId, tipo_id: tipoId, tamanho: 'PP',
        preco: 59.9, quantidade: 3, custo: null,
      }],
      p_pedido: 'chegaram 3 PP', p_resumo: '3 peças',
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens').select('item_id')
      .eq('operacao_id', operacaoId).eq('campo', 'criado').single()

    await ok(supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId }))

    const { data: item } = await supabase
      .from('itens_estoque').select('ativo, saldo').eq('id', log!.item_id).single()
    expect(item!.ativo).toBe(false)
    expect(item!.saldo).toBe(0)
  })

  it('recusa desfazer operação não reversível', async () => {
    const { itemId, marcaId } = await criarItemDeTeste(supabase, registro)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 4, p_tipo: 'inventario_inicial',
    }))
    const operacaoId = await ok(supabase.rpc('aplicar_distribuicao_assistente', {
      p_item_id: itemId,
      p_distribuicao: [{ tamanho: 'P', quantidade: 4 }],
      p_pedido: 'x', p_resumo: 'x',
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toMatch(/nao pode ser desfeita/i)
  })

  it('recusa desfazer duas vezes', async () => {
    const { itemId, marcaId, tipoId } = await criarItemDeTeste(supabase, registro, 39.9)
    const operacaoId = await ok(supabase.rpc('aplicar_edicao_cadastro_assistente', {
      p_itens: [{
        item_id: itemId, marca_id: marcaId, tipo_id: tipoId, preco: 49.9,
        marca_id_visto: marcaId, tipo_id_visto: tipoId, preco_visto: 39.9,
      }],
      p_pedido: 'x', p_resumo: 'x',
    }))

    await ok(supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId }))
    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('ja foi desfeita')
  })
})

describe('aplicar_custo_estimado_assistente', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('preenche o custo, marca como estimado e grava o log', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)

    const { data: operacaoId, error } = await supabase.rpc(
      'aplicar_custo_estimado_assistente',
      {
        p_itens: [{ item_id: itemId, custo: 64.646 }],
        p_pedido: 'estima o custo das peças da arara',
        p_resumo: '1 peça: custo estimado pelo preço (margem 125%, imposto 10%)',
      },
    )

    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio, custo_estimado').eq('id', itemId).single()
    expect(Number(item!.custo_medio)).toBe(64.646)
    expect(item!.custo_estimado).toBe(true)

    const { data: log } = await supabase
      .from('operacoes_assistente_itens')
      .select('campo, valor_anterior, valor_novo')
      .eq('operacao_id', operacaoId).single()

    expect(log!.campo).toBe('custo_medio')
    expect(log!.valor_anterior).toBeNull()
    expect(Number(log!.valor_novo)).toBe(64.646)
  })

  it('recusa quando a peça ganhou custo real entre a proposta e o aplicar', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)

    // A nota chegou enquanto a pessoa lia a proposta: custo medido vale mais
    // que estimativa, e sobrescrever aqui destruiria dado bom.
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_nf', p_custo_unitario: 70,
    }))

    const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('mudou desde a proposta')

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio, custo_estimado').eq('id', itemId).single()
    expect(Number(item!.custo_medio)).toBe(70)
    expect(item!.custo_estimado).toBe(false)
  })

  it('recusa custo zero ou negativo', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)

    for (const custo of [0, -1]) {
      const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
        p_itens: [{ item_id: itemId, custo }], p_pedido: 'x', p_resumo: 'x',
      })
      expect(error).not.toBeNull()
      expect(error!.message).toContain('custo invalido')
    }

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio').eq('id', itemId).single()
    expect(item!.custo_medio).toBeNull()
  })

  it('recusa lista vazia', async () => {
    const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [], p_pedido: 'x', p_resumo: 'x',
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('nenhum item')
  })

  it('recusa acima do teto de 50 itens', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    const itens = Array.from({ length: 51 }, () => ({ item_id: itemId, custo: 64.646 }))

    const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: itens, p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('teto')
  })

  // A RPC é uma transação só: meia estimativa aplicada deixaria o lucro do mês
  // misturando peça estimada com peça sem custo, sem nada na tela dizendo que
  // o lote parou no meio.
  it('não aplica nenhum item quando um deles falha', async () => {
    const { itemId: bom } = await criarItemDeTeste(supabase, registro, 160)
    const { itemId: ruim } = await criarItemDeTeste(supabase, registro, 45)

    const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: bom, custo: 64.646 }, { item_id: ruim, custo: 0 }],
      p_pedido: 'x', p_resumo: 'x',
    })

    expect(error?.message).toContain('custo invalido')

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio').eq('id', bom).single()
    expect(item!.custo_medio).toBeNull()
  })

  it('recusa peça inativa', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    await ok(supabase.rpc('excluir_item_estoque', { p_item_id: itemId }))

    const { error } = await supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    })

    expect(error).not.toBeNull()
    expect(error!.message).toMatch(/nao encontrada ou inativa/i)
  })
})

describe('vw_pecas_sem_custo', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('lista a peça cadastrada fora de nota com marca, tipo e preço', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)

    const { data, error } = await supabase
      .from('vw_pecas_sem_custo').select('*').eq('item_id', itemId).single()

    expect(error).toBeNull()
    expect(Number(data!.preco)).toBe(160)
    expect(data!.marca).toMatch(/^MarcaTeste/)
    expect(data!.tamanho).toBe('M')
  })

  // O filtro é o ledger, não o custo: peça que já recebeu nota fica de fora
  // mesmo continuando com custo_medio nulo, porque a parte que veio da nota
  // tem custo real e a estimativa estragaria a média ponderada seguinte.
  it('exclui peça que teve entrada por nota, mesmo sem custo gravado', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_nf', p_custo_unitario: null,
    }))

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio').eq('id', itemId).single()
    expect(item!.custo_medio).toBeNull() // continua sem custo...

    const { data } = await supabase
      .from('vw_pecas_sem_custo').select('item_id').eq('item_id', itemId)
    expect(data).toHaveLength(0) // ...e ainda assim não é candidata
  })

  it('mantém peça reposta à mão, que continua sem nota nenhuma', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 45)
    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 3, p_tipo: 'entrada_manual', p_custo_unitario: null,
    }))

    const { data } = await supabase
      .from('vw_pecas_sem_custo').select('item_id').eq('item_id', itemId)
    expect(data).toHaveLength(1)
  })

  it('tira a peça da lista depois que a estimativa é aplicada', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    await ok(supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    }))

    const { data } = await supabase
      .from('vw_pecas_sem_custo').select('item_id').eq('item_id', itemId)
    expect(data).toHaveLength(0)
  })

  it('exclui peça inativa', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    await ok(supabase.rpc('excluir_item_estoque', { p_item_id: itemId }))

    const { data } = await supabase
      .from('vw_pecas_sem_custo').select('item_id').eq('item_id', itemId)
    expect(data).toHaveLength(0)
  })
})

describe('desfazer_operacao_assistente: estimar_custo', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('devolve a peça ao estado sem custo', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    const operacaoId = await ok(supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    }))

    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio, custo_estimado').eq('id', itemId).single()
    expect(item!.custo_medio).toBeNull()
    expect(item!.custo_estimado).toBe(false)
  })

  // Sem esta guarda o desfazer apagaria um custo que já tem nota dentro: a
  // entrada posterior faz média ponderada por cima da estimativa, e zerar o
  // campo destruiria a parte medida junto com a deduzida.
  it('aborta quando o custo mudou depois da estimativa', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    const operacaoId = await ok(supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    }))

    await ok(supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_nf', p_custo_unitario: 80,
    }))

    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })

    expect(error).not.toBeNull()
    expect(error!.message).toMatch(/mudou desde a estimativa/i)

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio').eq('id', itemId).single()
    expect(item!.custo_medio).not.toBeNull()
  })

  it('recusa desfazer duas vezes', async () => {
    const { itemId } = await criarItemDeTeste(supabase, registro, 160)
    const operacaoId = await ok(supabase.rpc('aplicar_custo_estimado_assistente', {
      p_itens: [{ item_id: itemId, custo: 64.646 }], p_pedido: 'x', p_resumo: 'x',
    }))

    await ok(supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId }))
    const { error } = await supabase.rpc('desfazer_operacao_assistente', {
      p_operacao_id: operacaoId,
    })

    expect(error).not.toBeNull()
    expect(error!.message).toContain('ja foi desfeita')
  })
})
