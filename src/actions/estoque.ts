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
  // precisa mostrar a linha zerada, senão um saldo errado fica inalcançável
  if (!filtro.incluirZerados) query = query.gt('saldo', 0)
  if (filtro.marcaId) query = query.eq('marca_id', filtro.marcaId)
  if (filtro.tamanho) query = query.eq('tamanho', filtro.tamanho)

  const { data, error } = await query
  if (error) {
    console.error('listarEstoque:', error.message)
    throw new Error('Não foi possível carregar o estoque.')
  }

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

/**
 * Acha a linha de estoque de marca+tipo+tamanho+preço (criando se preciso) e
 * dá entrada, tudo numa RPC só (`entrada_manual_item`, `security definer`).
 * itens_estoque não aceita mais INSERT/UPDATE direto de `authenticated` só
 * essa e as demais funções de escrita conseguem mudar saldo ou custo.
 */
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

  const { data: itemId, error } = await supabase.rpc('entrada_manual_item', {
    p_marca_id: input.marcaId,
    p_tipo_id: input.tipoId,
    p_tamanho: input.tamanho,
    p_preco: input.preco,
    p_quantidade: input.quantidade,
    p_custo: input.custo ?? null,
    p_tipo: input.tipoMovimento,
  })

  if (error) {
    console.error('entradaManual:', error.message)
    return { erro: 'Não foi possível registrar a entrada.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return { itemId: itemId as string }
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
 * Uma única RPC (`distribuir_tamanhos`), uma única transação: ou toda peça
 * movida entra nas linhas de tamanho E a linha pendente baixa, ou nada muda.
 * Sem isso, uma falha no meio do caminho deixaria tamanhos já commitados e a
 * pendente sem baixar — um retry duplicaria o que já tinha entrado.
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
    .select('saldo')
    .eq('id', itemId)
    .single()

  if (!pendente) return { erro: 'Item não encontrado.' }
  if (total > pendente.saldo) return { erro: `Só há ${pendente.saldo} peças para distribuir.` }

  const { error } = await supabase.rpc('distribuir_tamanhos', {
    p_item_pendente_id: itemId,
    p_distribuicao: distribuicao
      .filter((d) => d.quantidade > 0)
      .map((d) => ({ tamanho: d.tamanho, quantidade: d.quantidade })),
  })

  if (error) {
    console.error('distribuirTamanhos:', error.message)
    return { erro: 'Não foi possível distribuir os tamanhos.' }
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
  const { data, error } = await supabase
    .from('configuracoes').select('margem_padrao, arredondamento').single()

  if (error) {
    console.error('lerConfiguracoes:', error.message)
    throw new Error('Não foi possível carregar as configurações.')
  }
  if (!data) {
    console.error('lerConfiguracoes: single() sem erro devolveu data nulo')
    throw new Error('Não foi possível carregar as configurações.')
  }

  return {
    margemPadrao: Number(data.margem_padrao),
    arredondamento: data.arredondamento as Arredondamento,
  }
}
