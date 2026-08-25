import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { clienteAdmin } from './setup'

/**
 * Prova que ter login não é ter acesso.
 *
 * O cenário simulado é o que aconteceria se o signup fosse reaberto no painel
 * do Supabase: um estranho pega a chave anon (que é pública, vai no bundle do
 * site), cria a própria conta e confirma pelo e-mail dele. Ele chega aqui com
 * uma sessão perfeitamente válida — `authenticated`, uid real, JWT assinado.
 *
 * A conta é criada e apagada dentro do próprio teste, via admin API, para não
 * depender do signup estar ligado nem deixar rastro no projeto da loja.
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

const EMAIL = `inativo-${crypto.randomUUID().slice(0, 8)}@teste.local`
const SENHA = crypto.randomUUID()

let intruso: SupabaseClient
let intrusoId: string

beforeAll(async () => {
  const { data, error } = await clienteAdmin().auth.admin.createUser({
    email: EMAIL,
    password: SENHA,
    email_confirm: true, // já nasce confirmada: é o pior caso, não o mais fácil
  })
  if (error) throw new Error(`Não foi possível criar a conta de teste: ${error.message}`)
  intrusoId = data.user!.id

  intruso = createClient(url, anon)
  const { error: erroLogin } = await intruso.auth.signInWithPassword({
    email: EMAIL,
    password: SENHA,
  })
  if (erroLogin) throw new Error(`Login do intruso falhou: ${erroLogin.message}`)
})

afterAll(async () => {
  if (intrusoId) await clienteAdmin().auth.admin.deleteUser(intrusoId)
})

describe('conta autenticada mas não liberada', () => {
  it('está de fato logada — o bloqueio não é falta de sessão', async () => {
    const { data } = await intruso.auth.getUser()
    expect(data.user?.id).toBe(intrusoId)
  })

  it('nasce com ativo = false', async () => {
    const { data } = await clienteAdmin()
      .from('profiles').select('ativo').eq('id', intrusoId).single()
    expect(data?.ativo).toBe(false)
  })

  const TABELAS = [
    'marcas', 'tipos_peca', 'itens_estoque', 'vendas', 'venda_itens',
    'movimentos_estoque', 'configuracoes', 'clientes', 'venda_pagamentos',
    'pagamentos_fiado', 'profiles',
  ] as const

  it.each(TABELAS)('não lê nada de %s', async (tabela) => {
    const { data, error } = await intruso.from(tabela).select('*').limit(1)
    // RLS sem policy aplicável devolve conjunto vazio, não erro.
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  const VIEWS = [
    'vw_vendas_mes', 'vw_receita_marca', 'vw_mais_vendidos',
    'vw_estoque_parado', 'vw_estoque_negativo', 'vw_saldo_cliente',
    'vw_pagamentos_mes',
  ] as const

  it.each(VIEWS)('não lê nada da view %s', async (view) => {
    const { data } = await intruso.from(view).select('*').limit(1)
    expect(data ?? []).toEqual([])
  })

  it('não escreve direto numa tabela de cadastro', async () => {
    const { error } = await intruso.from('marcas').insert({ nome: 'InvasorMarca' })
    expect(error).not.toBeNull()
  })

  it('não escreve pela RPC, que é security definer e passa por cima da RLS', async () => {
    // entrada_manual_item e não registrar_venda: esta não tem sobrecarga, então
    // o PostgREST resolve sem ambiguidade, e ela chega ao INSERT antes de
    // qualquer validação de FK — é o caminho que prova o trigger, não a FK.
    const { error } = await intruso.rpc('entrada_manual_item', {
      p_marca_id: crypto.randomUUID(),
      p_tipo_id: crypto.randomUUID(),
      p_tamanho: 'M',
      p_preco: 10,
      p_quantidade: 1,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toMatch(/conta sem acesso liberado/i)
  })

  it('não se auto-libera escrevendo em profiles', async () => {
    // Sem erro aqui: quando a RLS filtra as linhas de um UPDATE, o PostgREST
    // responde sucesso com zero linhas afetadas. Quem prova o bloqueio é o
    // valor no banco, não o retorno da chamada.
    await intruso.from('profiles').update({ ativo: true }).eq('id', intrusoId)

    const { data } = await clienteAdmin()
      .from('profiles').select('ativo').eq('id', intrusoId).single()
    expect(data?.ativo).toBe(false)
  })

  it('passa a enxergar o catálogo assim que é liberada', async () => {
    await clienteAdmin().from('profiles').update({ ativo: true }).eq('id', intrusoId)

    const { error } = await intruso.from('marcas').select('*').limit(1)
    expect(error).toBeNull()

    const { error: erroEscrita } = await intruso
      .from('marcas').insert({ nome: `LiberadaTeste${crypto.randomUUID().slice(0, 8)}` })
      .select('id').single()
    expect(erroEscrita).toBeNull()

    // Desfaz o que este teste criou — a suíte roda contra o banco real da loja.
    await clienteAdmin().from('marcas').delete().like('nome', 'LiberadaTeste%')
    await clienteAdmin().from('profiles').update({ ativo: false }).eq('id', intrusoId)
  })
})
