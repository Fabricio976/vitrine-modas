import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY!

/** Loga como o funcionário de teste, para auth.uid() existir dentro das RPCs. */
export async function clienteAutenticado(): Promise<SupabaseClient> {
  if (!url || !anon) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL/ANON_KEY ausentes. Rode com `npm run test:db`, que carrega .env.local.',
    )
  }

  const supabase = createClient(url, anon)
  const { error } = await supabase.auth.signInWithPassword({
    email: process.env.TESTE_EMAIL!,
    password: process.env.TESTE_SENHA!,
  })
  if (error) throw new Error(`Login de teste falhou: ${error.message}`)
  return supabase
}

/**
 * Cliente com a service role key: ignora RLS. Só para montar/desmontar
 * fixtures de teste (criar/apagar itens_estoque direto) — nunca para as
 * chamadas que o teste está de fato verificando, que continuam no cliente
 * autenticado normal (`clienteAutenticado`), sujeito à mesma RLS do app real.
 * itens_estoque só aceita escrita via RPC desde a migration de segurança
 * (`20260819130000_seguranca_itens_estoque.sql`); os testes de integração
 * precisam desse bypass porque montam a fixture com um insert direto.
 */
let admin: SupabaseClient | undefined
export function clienteAdmin(): SupabaseClient {
  if (!url || !serviceRole) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes. Rode com `npm run test:db`, que carrega .env.local.',
    )
  }
  admin ??= createClient(url, serviceRole)
  return admin
}

/**
 * Tudo que os testes criaram, para poder ser apagado no fim.
 *
 * Isto não é zelo excessivo: a suíte roda contra o mesmo projeto Supabase que a
 * loja usa, então uma marca de teste esquecida aparece na tela de venda de um
 * funcionário no dia seguinte.
 */
export type RegistroDeTeste = {
  marcas: string[]
  tipos: string[]
  itens: string[]
  clientes: string[]
}

export function novoRegistro(): RegistroDeTeste {
  return { marcas: [], tipos: [], itens: [], clientes: [] }
}

/** Cria marca/tipo/linha de estoque isolados e devolve os ids. */
export async function criarItemDeTeste(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
  preco = 89.9,
) {
  // randomUUID e não Date.now(): dois testes no mesmo milissegundo colidiriam
  // no índice único de marcas, e a falha pareceria um bug da RPC.
  const sufixo = crypto.randomUUID().slice(0, 8)

  const { data: marca, error: erroMarca } = await supabase
    .from('marcas').insert({ nome: `MarcaTeste${sufixo}` }).select('id').single()
  if (erroMarca) throw new Error(`Falha ao criar marca de teste: ${erroMarca.message}`)
  registro.marcas.push(marca!.id)

  const { data: tipo, error: erroTipo } = await supabase
    .from('tipos_peca').insert({ nome: `TipoTeste${sufixo}` }).select('id').single()
  if (erroTipo) throw new Error(`Falha ao criar tipo de teste: ${erroTipo.message}`)
  registro.tipos.push(tipo!.id)

  const { data: item, error: erroItem } = await clienteAdmin()
    .from('itens_estoque')
    .insert({ marca_id: marca!.id, tipo_id: tipo!.id, tamanho: 'M', preco_venda: preco })
    .select('id').single()
  if (erroItem) throw new Error(`Falha ao criar item de teste: ${erroItem.message}`)
  registro.itens.push(item!.id)

  return { marcaId: marca!.id, tipoId: tipo!.id, itemId: item!.id }
}

/** Cria só marca e tipo — para quando a própria RPC vai criar a linha. */
export async function criarMarcaETipo(supabase: SupabaseClient, registro: RegistroDeTeste) {
  const sufixo = crypto.randomUUID().slice(0, 8)

  const { data: marca, error: erroMarca } = await supabase
    .from('marcas').insert({ nome: `NotaMarca${sufixo}` }).select('id').single()
  if (erroMarca) throw new Error(`Falha ao criar marca de teste: ${erroMarca.message}`)
  registro.marcas.push(marca!.id)

  const { data: tipo, error: erroTipo } = await supabase
    .from('tipos_peca').insert({ nome: `NotaTipo${sufixo}` }).select('id').single()
  if (erroTipo) throw new Error(`Falha ao criar tipo de teste: ${erroTipo.message}`)
  registro.tipos.push(tipo!.id)

  return { marcaId: marca!.id as string, tipoId: tipo!.id as string, sufixo }
}

/** Cria um cliente isolado para os testes de fiado. */
export async function criarClienteDeTeste(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data: { user } } = await supabase.auth.getUser()

  const { data, error } = await supabase
    .from('clientes')
    .insert({ nome: `ClienteTeste${sufixo}`, telefone: '(88) 90000-0000', criado_por: user!.id })
    .select('id, nome')
    .single()
  if (error) throw new Error(`Falha ao criar cliente de teste: ${error.message}`)

  registro.clientes.push(data!.id as string)
  return { clienteId: data!.id as string, nome: data!.nome as string }
}

/**
 * Registra itens que a RPC criou por conta própria, para a limpeza alcançá-los.
 */
export async function registrarItensDaMarca(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
  marcaId: string,
) {
  const { data } = await supabase.from('itens_estoque').select('id').eq('marca_id', marcaId)
  for (const item of data ?? []) {
    if (!registro.itens.includes(item.id as string)) registro.itens.push(item.id as string)
  }
}

/** Apaga tudo que o registro acumulou, na ordem que as FKs permitem. */
export async function limparRegistro(supabase: SupabaseClient, registro: RegistroDeTeste) {
  // Abatimentos primeiro: eles seguram o cliente por FK.
  if (registro.clientes.length > 0) {
    await supabase.from('pagamentos_fiado').delete().in('cliente_id', registro.clientes)
  }

  if (registro.itens.length > 0) {
    const { data: linhas } = await supabase
      .from('venda_itens').select('venda_id').in('item_id', registro.itens)

    await supabase.from('movimentos_estoque').delete().in('item_id', registro.itens)

    const vendaIds = [...new Set((linhas ?? []).map((l) => l.venda_id as string))]
    if (vendaIds.length > 0) {
      // venda_itens cai junto por on delete cascade.
      await supabase.from('vendas').delete().in('id', vendaIds)
    }

    // O log do assistente referencia itens_estoque sem cascade: sem apagar as
    // operacoes primeiro, o delete do item abaixo falha e a fixture vaza.
    const { data: logs } = await clienteAdmin()
      .from('operacoes_assistente_itens').select('operacao_id').in('item_id', registro.itens)
    const operacoes = [...new Set((logs ?? []).map((l) => l.operacao_id as string))]
    if (operacoes.length > 0) {
      // operacoes_assistente_itens cai junto por on delete cascade.
      await clienteAdmin().from('operacoes_assistente').delete().in('id', operacoes)
    }

    // Antes do item: a FK nao tem cascade de proposito, entao o delete do item
    // falharia e o registro de teste vazaria para o banco real.
    await clienteAdmin().from('codigos_barras').delete().in('item_id', registro.itens)
    await clienteAdmin().from('codigos_identificacao').delete().in('item_id', registro.itens)

    await clienteAdmin().from('itens_estoque').delete().in('id', registro.itens)
  }

  if (registro.tipos.length > 0) {
    await supabase.from('tipos_peca').delete().in('id', registro.tipos)
  }
  if (registro.marcas.length > 0) {
    await supabase.from('marcas').delete().in('id', registro.marcas)
  }
  if (registro.clientes.length > 0) {
    await supabase.from('clientes').delete().in('id', registro.clientes)
  }

  registro.marcas.length = 0
  registro.tipos.length = 0
  registro.itens.length = 0
  registro.clientes.length = 0
}
