import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, clienteAdmin, novoRegistro, limparRegistro,
  criarMarcaETipo, type RegistroDeTeste,
} from './setup'

async function criarItem(
  registro: RegistroDeTeste,
  marcaId: string,
  tipoId: string,
  preco: number,
) {
  const { data, error } = await clienteAdmin()
    .from('itens_estoque')
    .insert({ marca_id: marcaId, tipo_id: tipoId, tamanho: 'M', preco_venda: preco, saldo: 1 })
    .select('id').single()
  if (error) throw new Error(`Falha ao criar item de teste: ${error.message}`)
  registro.itens.push(data!.id)
  return data!.id as string
}

async function vincular(codigo: string, itemId: string) {
  const { error } = await clienteAdmin()
    .from('codigos_barras')
    .insert({ codigo, item_id: itemId, origem: 'nota_xml' })
  if (error) throw new Error(`Falha ao vincular código de teste: ${error.message}`)
}

async function criarMarca(supabase: SupabaseClient, registro: RegistroDeTeste, prefixo: string) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data, error } = await supabase
    .from('marcas').insert({ nome: `${prefixo}${sufixo}` }).select('id').single()
  if (error) throw new Error(`Falha ao criar marca de teste: ${error.message}`)
  registro.marcas.push(data!.id)
  return data!.id as string
}

describe('codigos_barras', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('recusa o mesmo código apontando para duas peças', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const itemA = await criarItem(registro, marcaId, tipoId, 91.9)
    const itemB = await criarItem(registro, marcaId, tipoId, 92.9)
    const codigo = `789${crypto.randomUUID().replace(/\D/g, '').slice(0, 10)}`

    await vincular(codigo, itemA)

    const { error } = await clienteAdmin()
      .from('codigos_barras')
      .insert({ codigo, item_id: itemB, origem: 'aprendido' })

    // A PK e a garantia: um codigo apontando para duas pecas corromperia venda
    // em silencio, e o banco tem que recusar isso, nao a boa vontade do app.
    expect(error?.message).toContain('codigos_barras_pkey')
  })

  it('preserva o vínculo quando itens duplicados são fundidos', async () => {
    // itens_estoque_chave_uidx é deferrable initially deferred (ver
    // postgres-fk-reassign-antes-dedup-constraint-deferrable): dois inserts
    // diretos com a mesma chave falhariam de cara, um em cada transação.
    // A colisão só é tolerada dentro da MESMA transação que já vai colapsá-la
    // — exatamente o que fundir_marcas faz (reatribui marca_id em bloco e
    // chama fundir_itens_duplicados antes do commit). Por isso o teste cria
    // os itens em marcas diferentes e funde as marcas, em vez de inserir a
    // duplicata direto.
    const origem = await criarMarca(supabase, registro, 'CodBarrasOrigem')
    const destino = await criarMarca(supabase, registro, 'CodBarrasDestino')
    const { tipoId } = await criarMarcaETipo(supabase, registro)
    // Mesmo tipo, tamanho e preço: colidem na chave assim que a marca for
    // reatribuída para o destino.
    const itemOrigem = await criarItem(registro, origem, tipoId, 93.9)
    const itemDestino = await criarItem(registro, destino, tipoId, 93.9)
    const codigo = `789${crypto.randomUUID().replace(/\D/g, '').slice(0, 10)}`

    // Vincula ao que SERÁ absorvido: o colapso mantém a linha mais antiga
    // (array_agg ordenado por criado_em) — aqui, itemOrigem.
    await vincular(codigo, itemDestino)

    const { error } = await supabase.rpc('fundir_marcas', { p_origem: origem, p_destino: destino })
    expect(error).toBeNull()

    const { data } = await clienteAdmin()
      .from('codigos_barras').select('item_id').eq('codigo', codigo).single()

    expect(data?.item_id).toBe(itemOrigem)
  })

  it('grava os códigos de barras junto com a nota, na mesma transação', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const sufixo = crypto.randomUUID().replace(/\D/g, '').slice(0, 9)
    const codigoA = `7891${sufixo}`
    const codigoB = `7892${sufixo}`
    const chave = `9${crypto.randomUUID().replace(/\D/g, '').padEnd(43, '0').slice(0, 43)}`

    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chave,
      p_linhas: [{
        tipo_id: tipoId, tamanho: 'M', quantidade: 3, preco: 94.9, custo: 40,
        origem: 'BOARDSHORT TESTE M',
        // Dois SKUs do fabricante que colapsam numa linha só de estoque.
        codigos_barras: [codigoA, codigoB],
      }],
    })
    expect(error).toBeNull()

    const { data: item } = await clienteAdmin()
      .from('itens_estoque').select('id')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).single()
    registro.itens.push(item!.id)

    const { data: links } = await clienteAdmin()
      .from('codigos_barras').select('codigo, item_id, origem')
      .in('codigo', [codigoA, codigoB])

    expect(links).toHaveLength(2)
    expect(links!.every((l) => l.item_id === item!.id)).toBe(true)
    expect(links!.every((l) => l.origem === 'nota_xml')).toBe(true)
  })

  it('não deixa código órfão quando a nota é recusada por chave duplicada', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)
    const sufixo = crypto.randomUUID().replace(/\D/g, '').slice(0, 9)
    const chave = `8${crypto.randomUUID().replace(/\D/g, '').padEnd(43, '0').slice(0, 43)}`

    const linha = (codigo: string) => ({
      tipo_id: tipoId, tamanho: 'G', quantidade: 1, preco: 95.9, custo: 40,
      origem: 'CAMISETA TESTE G', codigos_barras: [codigo],
    })

    const primeira = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chave, p_linhas: [linha(`7893${sufixo}`)],
    })
    expect(primeira.error).toBeNull()

    const { data: item } = await clienteAdmin()
      .from('itens_estoque').select('id')
      .eq('marca_id', marcaId).eq('tipo_id', tipoId).single()
    registro.itens.push(item!.id)

    // Mesma chave: a nota tem que ser recusada inteira.
    const segunda = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chave, p_linhas: [linha(`7894${sufixo}`)],
    })
    expect(segunda.error?.message).toContain('nota ja importada')

    const { data: orfao } = await clienteAdmin()
      .from('codigos_barras').select('codigo').eq('codigo', `7894${sufixo}`).maybeSingle()

    // Nota recusada nao pode deixar nada para tras — a transacao e tudo ou nada.
    expect(orfao).toBeNull()
  })
})
