import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, clienteAdmin, novoRegistro, limparRegistro, criarMarcaETipo, ok,
  type RegistroDeTeste,
} from './setup'

async function criarMarca(supabase: SupabaseClient, registro: RegistroDeTeste, prefixo: string) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data, error } = await supabase
    .from('marcas').insert({ nome: `${prefixo}${sufixo}` }).select('id').single()
  if (error) throw new Error(`Falha ao criar marca de teste: ${error.message}`)
  registro.marcas.push(data!.id)
  return data!.id as string
}

describe('codigos_identificacao', () => {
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

  it('importar_nota grava um código por par (peça, código)', async () => {
    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `teste-${crypto.randomUUID()}`,
      p_linhas: [{
        tipo_id: tipoId, tamanho: 'M', quantidade: 2, preco: 95, custo: 45,
        origem: 'CAMISETA NAVAJO PRETO M', modelo: 'NAVAJO', codigos_barras: [],
        codigos_identificacao: ['CAM010227622000', 'CAM010227628000'],
        chave: `chave-${crypto.randomUUID()}`,
      }],
    })
    expect(error).toBeNull()

    const { data: item } = await clienteAdmin()
      .from('itens_estoque').select('id')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).eq('tamanho', 'M').single()
    registro.itens.push(item!.id)

    const { data: codigos } = await clienteAdmin()
      .from('codigos_identificacao').select('codigo').eq('item_id', item!.id)

    expect(codigos!.map((c) => c.codigo).sort()).toEqual(['CAM010227622000', 'CAM010227628000'])
  })

  it('reimportar o mesmo código na mesma peça não duplica nem falha', async () => {
    const { data: item } = await clienteAdmin()
      .from('itens_estoque').select('id')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).eq('tamanho', 'M').single()

    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `teste-${crypto.randomUUID()}`,
      p_linhas: [{
        tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 95, custo: 45,
        origem: 'CAMISETA NAVAJO PRETO M', modelo: 'NAVAJO', codigos_barras: [],
        codigos_identificacao: ['CAM010227622000'],
        chave: `chave-${crypto.randomUUID()}`,
      }],
    })

    expect(error).toBeNull()
    const { count } = await clienteAdmin()
      .from('codigos_identificacao').select('*', { count: 'exact', head: true })
      .eq('item_id', item!.id).eq('codigo', 'CAM010227622000')
    expect(count).toBe(1)
  })

  it('o mesmo código pode apontar para tamanhos diferentes', async () => {
    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `teste-${crypto.randomUUID()}`,
      p_linhas: [{
        tipo_id: tipoId, tamanho: 'G', quantidade: 1, preco: 95, custo: 45,
        origem: 'CAMISETA NAVAJO PRETO G', modelo: 'NAVAJO', codigos_barras: [],
        codigos_identificacao: ['CAM010227622000'],
        chave: `chave-${crypto.randomUUID()}`,
      }],
    })
    expect(error).toBeNull()

    const { data: itemG } = await clienteAdmin()
      .from('itens_estoque').select('id')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).eq('tamanho', 'G').single()
    registro.itens.push(itemG!.id)

    // Escopado aos itens que este teste criou (registro.itens): uma
    // contagem global por `codigo` sozinho vazava para dado de fora do teste
    // -- por exemplo, importar a nota real da Ondas no mesmo banco local usa
    // esse mesmo código literal, e a contagem global contava esse item alheio
    // junto, quebrando o teste sem nenhuma mudança no código sob teste.
    const { count } = await clienteAdmin()
      .from('codigos_identificacao').select('*', { count: 'exact', head: true })
      .eq('codigo', 'CAM010227622000').in('item_id', registro.itens)
    expect(count).toBe(2)
  })

  it('fundir_itens_duplicados reatribui os códigos em vez de quebrar', async () => {
    // itens_estoque_chave_uidx é deferrable initially deferred (ver
    // postgres-fk-reassign-antes-dedup-constraint-deferrable): dois inserts
    // diretos com a mesma chave falhariam de cara, um em cada transação. A
    // colisão só é tolerada dentro da MESMA transação que já vai colapsá-la —
    // exatamente o que fundir_marcas faz (reatribui marca_id em bloco e chama
    // fundir_itens_duplicados antes do commit). Por isso o teste cria os
    // itens em marcas diferentes e funde as marcas, em vez de inserir a
    // duplicata direto (mesmo padrão de codigos-barras.test.ts).
    const admin = clienteAdmin()
    const origem = await criarMarca(supabase, registro, 'CodIdentOrigem')
    const destino = await criarMarca(supabase, registro, 'CodIdentDestino')
    const criar = async (marca: string) => {
      const item = await ok(admin.from('itens_estoque').insert({
        marca_id: marca, tipo_id: tipoId, tamanho: 'PP', preco_venda: 70, saldo: 1,
      }).select('id').single())
      registro.itens.push(item.id)
      return item.id as string
    }
    // Mais antigo primeiro: fundir_itens_duplicados mantém a linha criada há
    // mais tempo (array_agg ordenado por criado_em) — aqui, itemOrigem.
    const itemOrigem = await criar(origem)
    const itemDestino = await criar(destino)
    await ok(admin.from('codigos_identificacao').insert([
      { item_id: itemOrigem, codigo: 'DUP-A' },
      { item_id: itemDestino, codigo: 'DUP-B' },
    ]))

    const { error } = await supabase.rpc('fundir_marcas', { p_origem: origem, p_destino: destino })
    expect(error).toBeNull()

    const { data: sobrevivente } = await admin
      .from('itens_estoque').select('id, saldo').eq('id', itemOrigem).single()
    expect(sobrevivente!.saldo).toBe(2)

    const { data: codigos } = await admin
      .from('codigos_identificacao').select('codigo').eq('item_id', itemOrigem)
    expect(codigos!.map((c) => c.codigo).sort()).toEqual(['DUP-A', 'DUP-B'])
  })

  it('distribuir_tamanhos leva o código da grade sortida para cada tamanho', async () => {
    const admin = clienteAdmin()
    const pendente = await ok(admin.from('itens_estoque').insert({
      marca_id: marcaId, tipo_id: tipoId, tamanho: null,
      pendente_tamanho: true, preco_venda: 80, saldo: 3,
    }).select('id').single())
    registro.itens.push(pendente.id)
    await ok(admin.from('codigos_identificacao').insert({ item_id: pendente.id, codigo: 'GRADE-1' }))

    const { error } = await supabase.rpc('distribuir_tamanhos', {
      p_item_pendente_id: pendente!.id,
      p_distribuicao: [{ tamanho: 'P', quantidade: 2 }, { tamanho: 'G', quantidade: 1 }],
    })
    expect(error).toBeNull()

    const { data: destinos } = await admin
      .from('itens_estoque').select('id, tamanho')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).eq('preco_venda', 80).in('tamanho', ['P', 'G'])
    destinos!.forEach((d) => registro.itens.push(d.id))

    for (const destino of destinos!) {
      const { data: codigos } = await admin
        .from('codigos_identificacao').select('codigo').eq('item_id', destino.id)
      expect(codigos!.map((c) => c.codigo)).toEqual(['GRADE-1'])
    }
  })
})
