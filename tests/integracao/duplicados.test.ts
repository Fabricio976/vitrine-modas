import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado, clienteAdmin, novoRegistro, limparRegistro, ok, type RegistroDeTeste } from './setup'

async function criarMarca(supabase: SupabaseClient, registro: RegistroDeTeste, prefixo: string) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data, error } = await supabase
    .from('marcas').insert({ nome: `${prefixo}${sufixo}` }).select('id').single()
  if (error) throw new Error(`Falha ao criar marca de teste: ${error.message}`)
  registro.marcas.push(data!.id)
  return data!.id as string
}

async function criarTipo(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
  prefixo: string,
  aliases: string[] = [],
) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data, error } = await supabase
    .from('tipos_peca').insert({ nome: `${prefixo}${sufixo}`, aliases }).select('id, nome').single()
  if (error) throw new Error(`Falha ao criar tipo de teste: ${error.message}`)
  registro.tipos.push(data!.id)
  return data as { id: string; nome: string }
}

/**
 * Cria o item com saldo/custo_medio arbitrários — direto pela service role,
 * já que a RPC de entrada não permite gravar um estado inicial qualquer (só
 * soma quantidade ao saldo existente). Client admin porque itens_estoque só
 * aceita escrita via RPC desde a migration de segurança.
 */
async function criarItem(
  registro: RegistroDeTeste,
  marcaId: string,
  tipoId: string,
  opcoes: { tamanho?: string; preco?: number; saldo?: number; custoMedio?: number } = {},
) {
  const { tamanho = 'M', preco = 89.9, saldo = 0, custoMedio = null } = opcoes
  const { data, error } = await clienteAdmin()
    .from('itens_estoque')
    .insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho, preco_venda: preco,
      saldo, custo_medio: custoMedio,
    })
    .select('id').single()
  if (error) throw new Error(`Falha ao criar item de teste: ${error.message}`)
  registro.itens.push(data!.id)
  return data!.id as string
}

describe('fundir_marcas', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('move o estoque para a marca destino e apaga a origem', async () => {
    const origem = await criarMarca(supabase, registro, 'FusaoOrigemMarca')
    const destino = await criarMarca(supabase, registro, 'FusaoDestinoMarca')
    const tipo = await criarTipo(supabase, registro, 'FusaoTipo')
    const item = await criarItem(registro, origem, tipo.id, { saldo: 4 })

    const { data: movidos, error } = await supabase.rpc('fundir_marcas', {
      p_origem: origem, p_destino: destino,
    })

    expect(error).toBeNull()
    expect(movidos).toBe(1)

    const { data: itemAtualizado } = await supabase
      .from('itens_estoque').select('marca_id').eq('id', item).single()
    expect(itemAtualizado!.marca_id).toBe(destino)

    const { data: marcaOrigem } = await supabase.from('marcas').select('id').eq('id', origem).maybeSingle()
    expect(marcaOrigem).toBeNull()
  })

  it('colapsa itens que viram duplicados após a fusão, somando saldo e ponderando o custo médio', async () => {
    const origem = await criarMarca(supabase, registro, 'FusaoOrigemMarca')
    const destino = await criarMarca(supabase, registro, 'FusaoDestinoMarca')
    const tipo = await criarTipo(supabase, registro, 'FusaoTipo')

    const itemOrigem = await criarItem(registro, origem, tipo.id, {
      tamanho: 'G', preco: 59.9, saldo: 3, custoMedio: 10,
    })
    const itemDestino = await criarItem(registro, destino, tipo.id, {
      tamanho: 'G', preco: 59.9, saldo: 2, custoMedio: 20,
    })

    const { data: { user } } = await supabase.auth.getUser()
    const { error: erroMovimento } = await supabase.from('movimentos_estoque').insert({
      item_id: itemOrigem, tipo: 'inventario_inicial', quantidade: 3, saldo_apos: 3, usuario_id: user!.id,
    })
    expect(erroMovimento).toBeNull()

    const { error } = await supabase.rpc('fundir_marcas', { p_origem: origem, p_destino: destino })
    expect(error).toBeNull()

    const { data: sobreviventes } = await supabase
      .from('itens_estoque')
      .select('id, saldo, custo_medio, marca_id')
      .eq('tipo_id', tipo.id).eq('tamanho', 'G').eq('preco_venda', 59.9)

    // O colapso mantém a linha mais antiga (por criado_em) como sobrevivente
    // — aqui, itemOrigem, já com marca_id reatribuído para o destino.
    expect(sobreviventes).toHaveLength(1)
    const sobrevivente = sobreviventes![0]
    expect(sobrevivente.id).toBe(itemOrigem)
    expect(sobrevivente.saldo).toBe(5)
    expect(Number(sobrevivente.custo_medio)).toBe(14)
    expect(sobrevivente.marca_id).toBe(destino)

    const { data: itemDestinoAinda } = await supabase
      .from('itens_estoque').select('id').eq('id', itemDestino).maybeSingle()
    expect(itemDestinoAinda).toBeNull()

    const { data: movimentoMigrado } = await supabase
      .from('movimentos_estoque').select('item_id').eq('item_id', itemOrigem)
    expect(movimentoMigrado).toHaveLength(1)
  })

  // Mesmo buraco da edição: o colapso apaga a linha absorvida, e o log do
  // assistente segurava a FK.
  it('colapso com peça ajustada pelo assistente conclui, e o ajuste perde o desfazer', async () => {
    const origem = await criarMarca(supabase, registro, 'FusaoAssistOrigem')
    const destino = await criarMarca(supabase, registro, 'FusaoAssistDestino')
    const tipo = await criarTipo(supabase, registro, 'FusaoAssistTipo')
    // O colapso mantém a linha mais antiga: a do destino nasce primeiro, a da origem é absorvida.
    const sobrevivente = await criarItem(registro, destino, tipo.id, { tamanho: 'P', preco: 49.9, saldo: 1 })
    const absorvida = await criarItem(registro, origem, tipo.id, { tamanho: 'P', preco: 49.9, saldo: 2 })

    const operacaoId = await ok(supabase.rpc('aplicar_ajuste_saldo_assistente', {
      p_itens: [{ item_id: absorvida, novo_saldo: 3, saldo_visto: 2 }],
      p_pedido: 'chegou mais uma', p_resumo: '2 → 3',
    }), 'Ajuste pelo assistente')

    const { error } = await supabase.rpc('fundir_marcas', { p_origem: origem, p_destino: destino })
    expect(error).toBeNull()

    const log = await ok(clienteAdmin().from('operacoes_assistente_itens').select('item_id').eq('operacao_id', operacaoId))
    expect(log.length).toBeGreaterThan(0)
    expect(log.every((l) => l.item_id === sobrevivente)).toBe(true)

    const { error: erroDesfazer } = await supabase.rpc('desfazer_operacao_assistente', { p_operacao_id: operacaoId })
    expect(erroDesfazer?.message).toMatch(/nao pode ser desfeita/)
  })

  it('recusa origem igual a destino', async () => {
    const marca = await criarMarca(supabase, registro, 'FusaoMesmaMarca')

    const { error } = await supabase.rpc('fundir_marcas', { p_origem: marca, p_destino: marca })

    expect(error?.message).toContain('origem e destino iguais')
  })
})

describe('fundir_tipos', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('move o estoque para o tipo destino, funde os apelidos e apaga a origem', async () => {
    const marca = await criarMarca(supabase, registro, 'FusaoMarca')
    const origem = await criarTipo(supabase, registro, 'FusaoOrigemTipo', ['apelidoorigem'])
    const destino = await criarTipo(supabase, registro, 'FusaoDestinoTipo', ['apelidodestino'])
    const item = await criarItem(registro, marca, origem.id, { saldo: 1 })

    const { data: movidos, error } = await supabase.rpc('fundir_tipos', {
      p_origem: origem.id, p_destino: destino.id,
    })

    expect(error).toBeNull()
    expect(movidos).toBe(1)

    const { data: itemAtualizado } = await supabase
      .from('itens_estoque').select('tipo_id').eq('id', item).single()
    expect(itemAtualizado!.tipo_id).toBe(destino.id)

    const { data: tipoOrigem } = await supabase.from('tipos_peca').select('id').eq('id', origem.id).maybeSingle()
    expect(tipoOrigem).toBeNull()

    const { data: tipoDestino } = await supabase
      .from('tipos_peca').select('aliases').eq('id', destino.id).single()
    expect(tipoDestino!.aliases).toEqual(
      expect.arrayContaining(['apelidodestino', 'apelidoorigem', origem.nome.toUpperCase()]),
    )
  })

  it('colapsa itens que viram duplicados após a fusão', async () => {
    const marca = await criarMarca(supabase, registro, 'FusaoMarca')
    const origem = await criarTipo(supabase, registro, 'FusaoOrigemTipo')
    const destino = await criarTipo(supabase, registro, 'FusaoDestinoTipo')

    const itemOrigem = await criarItem(registro, marca, origem.id, {
      tamanho: 'P', preco: 39.9, saldo: 1, custoMedio: 12,
    })
    const itemDestino = await criarItem(registro, marca, destino.id, {
      tamanho: 'P', preco: 39.9, saldo: 4, custoMedio: 8,
    })

    const { error } = await supabase.rpc('fundir_tipos', { p_origem: origem.id, p_destino: destino.id })
    expect(error).toBeNull()

    const { data: sobreviventes } = await supabase
      .from('itens_estoque')
      .select('id, saldo, custo_medio')
      .eq('marca_id', marca).eq('tamanho', 'P').eq('preco_venda', 39.9)

    // Mesma regra do colapso por marca: sobrevive a linha mais antiga.
    expect(sobreviventes).toHaveLength(1)
    expect(sobreviventes![0].id).toBe(itemOrigem)
    expect(sobreviventes![0].saldo).toBe(5)
    expect(Number(sobreviventes![0].custo_medio)).toBe(8.8)

    const { data: itemDestinoAinda } = await supabase
      .from('itens_estoque').select('id').eq('id', itemDestino).maybeSingle()
    expect(itemDestinoAinda).toBeNull()
  })

  it('recusa origem igual a destino', async () => {
    const tipo = await criarTipo(supabase, registro, 'FusaoMesmoTipo')

    const { error } = await supabase.rpc('fundir_tipos', { p_origem: tipo.id, p_destino: tipo.id })

    expect(error?.message).toContain('origem e destino iguais')
  })
})
