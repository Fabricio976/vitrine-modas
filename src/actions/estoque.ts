'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type LinhaEstoque = {
  id: string
  marca: string
  marcaId: string
  tipo: string
  modelo: string | null
  tamanho: string | null
  preco: number
  saldo: number
  pendenteTamanho: boolean
  codigos: string[]
}

export async function listarEstoque(
  filtro: { marcaId?: string; tamanho?: string; incluirZerados?: boolean } = {},
): Promise<LinhaEstoque[]> {
  const supabase = await criarClienteServidor()

  let query = supabase
    .from('itens_estoque')
    .select('id, tamanho, preco_venda, saldo, pendente_tamanho, modelo, marcas(id, nome), tipos_peca(nome), codigos_identificacao(codigo)')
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
    pendente_tamanho: boolean; modelo: string | null
    marcas: { id: string; nome: string }; tipos_peca: { nome: string }
    codigos_identificacao: { codigo: string }[] | null
  }

  return ((data ?? []) as unknown as Bruto[]).map((r) => ({
    id: r.id,
    marca: r.marcas.nome,
    marcaId: r.marcas.id,
    tipo: r.tipos_peca.nome,
    modelo: r.modelo,
    tamanho: r.tamanho,
    preco: Number(r.preco_venda),
    saldo: r.saldo,
    pendenteTamanho: r.pendente_tamanho,
    codigos: (r.codigos_identificacao ?? []).map((c) => c.codigo),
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
 * Corrige o cadastro da peça (marca, tipo, tamanho, preço) sem mexer no
 * saldo — RPC `security definer` (`editar_item_estoque`). Se a nova
 * combinação colidir com outra peça, as duas são fundidas (mesma marca,
 * tipo, tamanho e preço é a mesma peça, por definição): saldos somados,
 * custo médio ponderado, histórico e códigos realocados. A tela avisa antes
 * quando enxerga a colisão; o banco nunca recusa.
 */
export async function editarItemEstoque(input: {
  itemId: string
  marcaId: string
  tipoId: string
  tamanho: string | null
  preco: number
}): Promise<{ erro?: string }> {
  if (input.preco <= 0) return { erro: 'Informe o preço de venda.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('editar_item_estoque', {
    p_item_id: input.itemId,
    p_marca_id: input.marcaId,
    p_tipo_id: input.tipoId,
    p_tamanho: input.tamanho,
    p_preco: input.preco,
  })

  if (error) {
    console.error('editarItemEstoque:', error.message)
    return { erro: 'Não foi possível salvar as alterações.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

/**
 * Exclui a peça do cadastro (soft delete via RPC `excluir_item_estoque`):
 * zera o saldo registrando um ajuste no histórico e marca `ativo = false`.
 * Funciona mesmo com saldo > 0 — é para consertar um cadastro errado, não
 * só para peça já zerada.
 */
export async function excluirItemEstoque(itemId: string): Promise<{ erro?: string }> {
  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('excluir_item_estoque', { p_item_id: itemId })

  if (error) {
    console.error('excluirItemEstoque:', error.message)
    return { erro: 'Não foi possível excluir a peça.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

/**
 * Corrige o saldo de vários tamanhos da mesma peça numa transação só
 * (`ajustar_saldos`). Tamanho ajustado para 0 sai do cadastro — contar zero
 * na arara quer dizer que a peça não tem aquele tamanho; repor reativa a
 * mesma linha.
 */
export async function ajustarSaldos(
  ajustes: { itemId: string; novoSaldo: number }[],
): Promise<{ erro?: string }> {
  if (ajustes.length === 0) return { erro: 'Nada para salvar.' }
  if (ajustes.some((a) => !Number.isInteger(a.novoSaldo) || a.novoSaldo < 0)) {
    return { erro: 'Saldo inválido.' }
  }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('ajustar_saldos', {
    p_ajustes: ajustes.map((a) => ({ item_id: a.itemId, novo_saldo: a.novoSaldo })),
    p_motivo: 'Correção de saldo',
  })

  if (error) {
    console.error('ajustarSaldos:', error.message)
    return { erro: 'Não foi possível salvar a correção de saldo.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

/**
 * Corrige o cadastro da peça inteira (`editar_peca`): marca, tipo e preço
 * valem para todos os tamanhos. É obrigatório ser em bloco — o preço faz
 * parte do que agrupa a peça na tela, então mudar tamanho a tamanho partiria
 * a peça em duas linhas no meio da edição. Colisão com outra peça funde, não
 * recusa (ver editarItemEstoque).
 */
export async function editarPeca(input: {
  itemIds: string[]
  marcaId: string
  tipoId: string
  preco: number
}): Promise<{ erro?: string }> {
  if (input.itemIds.length === 0) return { erro: 'Nenhuma peça para salvar.' }
  if (input.preco <= 0) return { erro: 'Informe o preço de venda.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('editar_peca', {
    p_item_ids: input.itemIds,
    p_marca_id: input.marcaId,
    p_tipo_id: input.tipoId,
    p_preco: input.preco,
  })

  if (error) {
    console.error('editarPeca:', error.message)
    return { erro: 'Não foi possível salvar as alterações.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

/**
 * Exclui a peça inteira (`excluir_peca`): cada tamanho tem o saldo zerado
 * com o ajuste registrado no histórico e sai do cadastro, tudo numa
 * transação — N chamadas soltas poderiam deixar a peça metade excluída.
 */
export async function excluirPeca(itemIds: string[]): Promise<{ erro?: string }> {
  if (itemIds.length === 0) return { erro: 'Nenhuma peça para excluir.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('excluir_peca', { p_item_ids: itemIds })

  if (error) {
    console.error('excluirPeca:', error.message)
    return { erro: 'Não foi possível excluir a peça.' }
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
