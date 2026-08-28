'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sugerirParecido, normalizar } from '@/lib/texto'

export type Marca = { id: string; nome: string }
export type TipoPeca = { id: string; nome: string }

export async function listarMarcas(): Promise<Marca[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from('marcas').select('id, nome').order('nome')
  if (error) {
    console.error('listarMarcas:', error.message)
    throw new Error('Não foi possível carregar as marcas.')
  }
  return data ?? []
}

export async function listarTipos(): Promise<TipoPeca[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from('tipos_peca').select('id, nome').order('nome')
  if (error) {
    console.error('listarTipos:', error.message)
    throw new Error('Não foi possível carregar os tipos de peça.')
  }
  return data ?? []
}

/**
 * Cria uma marca, mas antes procura uma quase idêntica que já exista.
 *
 * Quando `confirmado` é falso e há um parecido, nada é gravado e a sugestão
 * volta para a tela perguntar se o usuário quer mesmo criar a nova marca. 
 * Se `confirmado`, a marca é criada mesmo que haja uma parecida.
 */
export async function criarMarca(
  nome: string,
  confirmado = false,
): Promise<{ marca?: Marca; sugestao?: Marca; erro?: string }> {
  const limpo = nome.trim()
  if (limpo.length < 2) return { erro: 'Informe o nome da marca.' }

  let existentes: Marca[]
  try {
    existentes = await listarMarcas()
  } catch {
    return { erro: 'Não foi possível verificar marcas existentes.' }
  }

  if (!confirmado) {
    const parecida = sugerirParecido(limpo, existentes, (m) => m.nome)
    if (parecida) return { sugestao: parecida }
  }

  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('marcas').insert({ nome: limpo }).select('id, nome').single()

  // 23505 = unique_violation em nome_normalizado: a marca já existe com outra
  // grafia de caixa/acento. Devolver a existente em vez de falhar.
  if (error?.code === '23505') {
    const { data: existente, error: erroSelect } = await supabase
      .from('marcas').select('id, nome')
      .eq('nome_normalizado', normalizar(limpo))
      .single()
    if (existente) return { marca: existente }
    console.error('criarMarca/fallback:', erroSelect?.message ?? 'sem linha encontrada')
    return { erro: 'Marca já cadastrada.' }
  }

  if (error) {
    console.error('criarMarca:', error.code, error.message)
    return { erro: 'Não foi possível cadastrar a marca.' }
  }

  revalidatePath('/estoque')
  return { marca: data }
}

/**
 * Acha um tipo de peça pelo nome exato ou cria uma nova. Sem a etapa de sugestão
 * fuzzy que `criarMarca` tem: o dicionário de tipos já vem semeado e pequeno,
 * então o risco de duplicata é baixo e isto alimenta o atalho de balcão
 * (peça sem cadastro), que precisa ser rápido, não interativo.
 */
export async function acharOuCriarTipo(nome: string): Promise<{ tipo?: TipoPeca; erro?: string }> {
  const limpo = nome.trim()
  if (limpo.length < 2) return { erro: 'Informe o tipo da peça.' }

  const supabase = await criarClienteServidor()

  const { data: existente } = await supabase
    .from('tipos_peca').select('id, nome')
    .eq('nome_normalizado', normalizar(limpo))
    .maybeSingle()
  if (existente) return { tipo: existente }

  const { data, error } = await supabase
    .from('tipos_peca').insert({ nome: limpo }).select('id, nome').single()

  if (error?.code === '23505') {
    const { data: criadoEntreMeio, error: erroSelect } = await supabase
      .from('tipos_peca').select('id, nome')
      .eq('nome_normalizado', normalizar(limpo))
      .single()
    if (criadoEntreMeio) return { tipo: criadoEntreMeio }
    console.error('acharOuCriarTipo/fallback:', erroSelect?.message ?? 'sem linha encontrada')
    return { erro: 'Tipo já cadastrado.' }
  }

  if (error) {
    console.error('acharOuCriarTipo:', error.code, error.message)
    return { erro: 'Não foi possível cadastrar o tipo de peça.' }
  }

  revalidatePath('/estoque')
  return { tipo: data }
}

/**
 * Junta uma marca duplicada na sobrevivente: todo o estoque muda de dono e a
 * origem deixa de existir. Definitivo (não tem desfazer)
 */
export async function fundirMarcas(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha duas marcas diferentes.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('fundir_marcas', { p_origem: origemId, p_destino: destinoId })

  if (error) {
    console.error('fundirMarcas:', error.message)
    return { erro: 'Não foi possível fundir as marcas.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

// Igual a `fundirMarcas`, mas para tipos de peças os apelidos também migram
export async function fundirTipos(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha dois tipos diferentes.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('fundir_tipos', { p_origem: origemId, p_destino: destinoId })

  if (error) {
    console.error('fundirTipos:', error.message)
    return { erro: 'Não foi possível fundir os tipos.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}