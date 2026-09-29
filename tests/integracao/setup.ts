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
 * Preparação de teste que precisa dar certo: devolve o `data` ou lança.
 * Descartar o `error` fazia o teste seguir com a fixture pela metade e passar
 * pelo motivo errado (sem venda não há dívida, sem movimento o ledger fecha).
 */
type DadoDoSucesso<R> = Extract<R, { error: null }> extends { data: infer D } ? D : never

export async function ok<R extends { data: unknown; error: { message: string } | null }>(
  consulta: PromiseLike<R>,
  etapa = 'Preparação do teste',
): Promise<DadoDoSucesso<R>> {
  const resposta = await consulta
  if (resposta.error) throw new Error(`${etapa} falhou: ${resposta.error.message}`)
  return resposta.data as DadoDoSucesso<R>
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

export async function criarItemComSaldo(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
  preco: number,
  saldo: number,
): Promise<string> {
  const { itemId } = await criarItemDeTeste(supabase, registro, preco)
  if (saldo > 0) {
    // Lança em vez de seguir: com a entrada falhando em silêncio, testes de
    // "recusa" passavam por "estoque insuficiente" em vez da regra que nomeiam.
    const { error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: saldo, p_tipo: 'entrada_manual',
    })
    if (error) throw new Error(`Falha ao dar entrada no item de teste: ${error.message}`)
  }
  return itemId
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
  const itens = await ok(supabase.from('itens_estoque').select('id').eq('marca_id', marcaId))
  for (const item of itens) {
    if (!registro.itens.includes(item.id as string)) registro.itens.push(item.id as string)
  }
}

/**
 * Apaga tudo que o registro acumulou, na ordem que as FKs permitem.
 *
 * Cada passo lança: com os erros descartados, uma execução com falhas deixava
 * marcas e peças de teste no banco sem aviso — em produção, na tela de venda.
 */
export async function limparRegistro(supabase: SupabaseClient, registro: RegistroDeTeste) {
  const limpeza = (tabela: string) => `Limpeza de ${tabela}`

  // Abatimentos primeiro: eles seguram o cliente por FK.
  if (registro.clientes.length > 0) {
    await ok(supabase.from('pagamentos_fiado').delete().in('cliente_id', registro.clientes),
      limpeza('pagamentos_fiado'))
  }

  if (registro.itens.length > 0) {
    const linhas = await ok(supabase
      .from('venda_itens').select('venda_id').in('item_id', registro.itens), limpeza('venda_itens'))

    await ok(supabase.from('movimentos_estoque').delete().in('item_id', registro.itens),
      limpeza('movimentos_estoque'))

    const vendaIds = [...new Set(linhas.map((l) => l.venda_id as string))]
    if (vendaIds.length > 0) {
      // venda_itens cai junto por on delete cascade.
      await ok(supabase.from('vendas').delete().in('id', vendaIds), limpeza('vendas'))
    }

    // O log do assistente referencia itens_estoque sem cascade: sem apagar as
    // operacoes primeiro, o delete do item abaixo falha e a fixture vaza.
    const logs = await ok(clienteAdmin()
      .from('operacoes_assistente_itens').select('operacao_id').in('item_id', registro.itens),
    limpeza('operacoes_assistente_itens'))
    const operacoes = [...new Set(logs.map((l) => l.operacao_id as string))]
    if (operacoes.length > 0) {
      // operacoes_assistente_itens cai junto por on delete cascade.
      await ok(clienteAdmin().from('operacoes_assistente').delete().in('id', operacoes),
        limpeza('operacoes_assistente'))
    }

    // Antes do item: a FK nao tem cascade de proposito, entao o delete do item
    // falharia e o registro de teste vazaria para o banco real.
    await ok(clienteAdmin().from('codigos_barras').delete().in('item_id', registro.itens),
      limpeza('codigos_barras'))
    await ok(clienteAdmin().from('codigos_identificacao').delete().in('item_id', registro.itens),
      limpeza('codigos_identificacao'))

    await ok(clienteAdmin().from('itens_estoque').delete().in('id', registro.itens),
      limpeza('itens_estoque'))
  }

  if (registro.tipos.length > 0) {
    await ok(supabase.from('tipos_peca').delete().in('id', registro.tipos), limpeza('tipos_peca'))
  }
  if (registro.marcas.length > 0) {
    await ok(supabase.from('marcas').delete().in('id', registro.marcas), limpeza('marcas'))
  }
  if (registro.clientes.length > 0) {
    await ok(supabase.from('clientes').delete().in('id', registro.clientes), limpeza('clientes'))
  }

  registro.marcas.length = 0
  registro.tipos.length = 0
  registro.itens.length = 0
  registro.clientes.length = 0
}
