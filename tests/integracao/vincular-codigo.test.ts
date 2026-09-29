import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, clienteAdmin, novoRegistro, limparRegistro,
  criarMarcaETipo, ok, type RegistroDeTeste,
} from './setup'

async function criarItem(registro: RegistroDeTeste, marcaId: string, tipoId: string, preco: number) {
  const { data, error } = await clienteAdmin()
    .from('itens_estoque')
    .insert({ marca_id: marcaId, tipo_id: tipoId, tamanho: 'M', preco_venda: preco, saldo: 1 })
    .select('id').single()
  if (error) throw new Error(`Falha ao criar item de teste: ${error.message}`)
  registro.itens.push(data!.id)
  return data!.id as string
}

const novoCodigo = () => `789${crypto.randomUUID().replace(/\D/g, '').padEnd(10, '0').slice(0, 10)}`

describe('vincular_codigo', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => { supabase = await clienteAutenticado() })
  afterAll(async () => { await limparRegistro(supabase, registro) })

  it('cria o vínculo quando o código é novo', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const item = await criarItem(registro, marcaId, tipoId, 71.9)

    const { data, error } = await supabase.rpc('vincular_codigo', {
      p_codigo: novoCodigo(), p_item_id: item,
    })

    expect(error).toBeNull()
    expect(data).toMatchObject({ status: 'criado' })
  })

  it('é idempotente para o mesmo código e a mesma peça', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const item = await criarItem(registro, marcaId, tipoId, 72.9)
    const codigo = novoCodigo()

    await ok(supabase.rpc('vincular_codigo', { p_codigo: codigo, p_item_id: item }))
    const { data } = await supabase.rpc('vincular_codigo', { p_codigo: codigo, p_item_id: item })

    expect(data).toMatchObject({ status: 'ja_existia' })
  })

  it('devolve conflito em vez de reapontar o código calado', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const itemA = await criarItem(registro, marcaId, tipoId, 73.9)
    const itemB = await criarItem(registro, marcaId, tipoId, 74.9)
    const codigo = novoCodigo()

    await ok(supabase.rpc('vincular_codigo', { p_codigo: codigo, p_item_id: itemA }))
    const { data } = await supabase.rpc('vincular_codigo', { p_codigo: codigo, p_item_id: itemB })

    expect(data).toMatchObject({ status: 'conflito', item_id_atual: itemA })

    // E o vinculo continua onde estava: a RPC nao decide sozinha.
    const { data: link } = await clienteAdmin()
      .from('codigos_barras').select('item_id').eq('codigo', codigo).single()
    expect(link?.item_id).toBe(itemA)
  })

  it('reatribui apenas quando pedido de propósito', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const itemA = await criarItem(registro, marcaId, tipoId, 75.9)
    const itemB = await criarItem(registro, marcaId, tipoId, 76.9)
    const codigo = novoCodigo()

    await ok(supabase.rpc('vincular_codigo', { p_codigo: codigo, p_item_id: itemA }))
    const { error } = await supabase.rpc('reatribuir_codigo', { p_codigo: codigo, p_item_id: itemB })
    expect(error).toBeNull()

    const { data: link } = await clienteAdmin()
      .from('codigos_barras').select('item_id').eq('codigo', codigo).single()
    expect(link?.item_id).toBe(itemB)
  })

  it('recusa vincular a uma peça que não existe', async () => {
    const { error } = await supabase.rpc('vincular_codigo', {
      p_codigo: novoCodigo(), p_item_id: crypto.randomUUID(),
    })
    expect(error?.message).toContain('item inexistente')
  })
})
