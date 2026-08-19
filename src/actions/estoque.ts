'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import type { Arredondamento } from '@/lib/preco'

export type LinhaEstoque = {
  id: string
  marca: string
  marcaId: string
  tipo: string
  tamanho: string | null
  preco: number
  saldo: number
  pendenteTamanho: boolean
}

export async function listarEstoque(
  filtro: { marcaId?: string; tamanho?: string; incluirZerados?: boolean } = {},
): Promise<LinhaEstoque[]> {
  const supabase = await criarClienteServidor()

  let query = supabase
    .from('itens_estoque')
    .select('id, tamanho, preco_venda, saldo, pendente_tamanho, marcas(id, nome), tipos_peca(nome)')
    .eq('ativo', true)

  // A tela de venda nunca pode oferecer o que não existe; a tela de estoque
  // precisa mostrar a linha zerada, senão um saldo errado fica inalcançável —
  // o item desaparece exatamente quando alguém precisa corrigi-lo.
  if (!filtro.incluirZerados) query = query.gt('saldo', 0)

  if (filtro.marcaId) query = query.eq('marca_id', filtro.marcaId)
  if (filtro.tamanho) query = query.eq('tamanho', filtro.tamanho)

  const { data, error } = await query
  if (error) console.error('listarEstoque:', error.message)

  type Bruto = {
    id: string; tamanho: string | null; preco_venda: number; saldo: number
    pendente_tamanho: boolean
    marcas: { id: string; nome: string }; tipos_peca: { nome: string }
  }

  return ((data ?? []) as unknown as Bruto[]).map((r) => ({
    id: r.id,
    marca: r.marcas.nome,
    marcaId: r.marcas.id,
    tipo: r.tipos_peca.nome,
    tamanho: r.tamanho,
    preco: Number(r.preco_venda),
    saldo: r.saldo,
    pendenteTamanho: r.pendente_tamanho,
  }))
}

/** Localiza a linha de estoque de marca+tipo+tamanho+preço, ou undefined. */
async function acharLinha(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  input: { marcaId: string; tipoId: string; tamanho: string | null; preco: number },
): Promise<string | undefined> {
  let busca = supabase
    .from('itens_estoque')
    .select('id')
    .eq('marca_id', input.marcaId)
    .eq('tipo_id', input.tipoId)
    .eq('preco_venda', input.preco)

  // Tamanho nulo exige `.is()`, não `.eq()` — em SQL `tamanho = NULL` nunca é
  // verdadeiro, então usar eq aqui perderia toda linha de tamanho pendente e
  // criaria uma duplicata a cada entrada.
  busca = input.tamanho === null
    ? busca.is('tamanho', null)
    : busca.eq('tamanho', input.tamanho)

  const { data } = await busca.maybeSingle()
  return data?.id
}

export async function entradaManual(input: {
  marcaId: string
  tipoId: string
  tamanho: string | null
  preco: number
  quantidade: number
  custo?: number
  tipoMovimento: 'entrada_manual' | 'inventario_inicial'
}): Promise<{ erro?: string; itemId?: string }> {
  if (input.quantidade <= 0) return { erro: 'Quantidade deve ser maior que zero.' }
  if (input.preco <= 0) return { erro: 'Informe o preço de venda.' }

  const supabase = await criarClienteServidor()

  let itemId = await acharLinha(supabase, input)

  if (!itemId) {
    const { data: criado, error } = await supabase
      .from('itens_estoque')
      .insert({
        marca_id: input.marcaId,
        tipo_id: input.tipoId,
        tamanho: input.tamanho,
        pendente_tamanho: input.tamanho === null,
        preco_venda: input.preco,
      })
      .select('id')
      .single()

    // 23505 = alguém criou a mesma linha entre a busca e o insert. A linha que
    // queríamos existe agora; usá-la é o comportamento certo, não falhar.
    if (error?.code === '23505') {
      itemId = await acharLinha(supabase, input)
    } else if (error) {
      console.error('entradaManual/insert:', error.message)
      return { erro: 'Não foi possível criar o item de estoque.' }
    } else {
      itemId = criado.id
    }

    if (!itemId) return { erro: 'Não foi possível criar o item de estoque.' }
  }

  const { error: erroRpc } = await supabase.rpc('dar_entrada', {
    p_item_id: itemId,
    p_quantidade: input.quantidade,
    p_tipo: input.tipoMovimento,
    p_custo_unitario: input.custo ?? null,
  })

  if (erroRpc) {
    console.error('entradaManual/dar_entrada:', erroRpc.message)
    return { erro: 'Não foi possível registrar a entrada.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return { itemId }
}

export async function ajustarSaldo(
  itemId: string,
  novoSaldo: number,
  motivo: string,
): Promise<{ erro?: string }> {
  if (!Number.isInteger(novoSaldo) || novoSaldo < 0) return { erro: 'Saldo inválido.' }
  if (motivo.trim().length < 3) return { erro: 'Descreva o motivo do ajuste.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('ajustar_saldo', {
    p_item_id: itemId,
    p_novo_saldo: novoSaldo,
    p_motivo: motivo.trim(),
  })

  if (error) {
    console.error('ajustarSaldo:', error.message)
    return { erro: 'Não foi possível ajustar o saldo.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

/**
 * Distribui uma linha de "grade sortida" (tamanho pendente) em tamanhos reais.
 *
 * Implementada como um ajuste para baixo na linha pendente mais uma entrada em
 * cada linha de tamanho — assim toda peça movida deixa rastro no histórico. A
 * linha pendente é zerada, não apagada: seu histórico de movimentos precisa
 * continuar ligado a alguma linha.
 */
export async function distribuirTamanhos(
  itemId: string,
  distribuicao: { tamanho: string; quantidade: number }[],
): Promise<{ erro?: string }> {
  const total = distribuicao.reduce((s, d) => s + d.quantidade, 0)
  if (total <= 0) return { erro: 'Informe ao menos uma peça.' }

  const supabase = await criarClienteServidor()

  const { data: pendente } = await supabase
    .from('itens_estoque')
    .select('id, marca_id, tipo_id, preco_venda, custo_medio, saldo')
    .eq('id', itemId)
    .single()

  if (!pendente) return { erro: 'Item não encontrado.' }
  if (total > pendente.saldo) return { erro: `Só há ${pendente.saldo} peças para distribuir.` }

  for (const d of distribuicao) {
    if (d.quantidade <= 0) continue

    const r = await entradaManual({
      marcaId: pendente.marca_id,
      tipoId: pendente.tipo_id,
      tamanho: d.tamanho,
      preco: Number(pendente.preco_venda),
      quantidade: d.quantidade,
      custo: pendente.custo_medio ? Number(pendente.custo_medio) : undefined,
      tipoMovimento: 'entrada_manual',
    })
    if (r.erro) return { erro: r.erro }
  }

  const { error } = await supabase.rpc('ajustar_saldo', {
    p_item_id: itemId,
    p_novo_saldo: pendente.saldo - total,
    p_motivo: 'Distribuição de grade sortida por tamanho',
  })

  if (error) {
    console.error('distribuirTamanhos/ajustar_saldo:', error.message)
    return { erro: 'Não foi possível baixar a linha pendente.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

export async function lerConfiguracoes(): Promise<{
  margemPadrao: number
  arredondamento: Arredondamento
}> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase
    .from('configuracoes').select('margem_padrao, arredondamento').single()

  return {
    margemPadrao: Number(data?.margem_padrao ?? 120),
    arredondamento: (data?.arredondamento ?? 'centavo_90') as Arredondamento,
  }
}
