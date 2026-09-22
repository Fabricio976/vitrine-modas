'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sugerirParecido, normalizar } from '@/lib/texto'
import { executarRpc, TELAS_ESTOQUE } from './rpc'
import type { Marca, TipoPeca } from '@/lib/catalogo/tipos'

// Formatos em `@/lib/catalogo/tipos`; reexportados para não mexer em quem já
// importava de cá. Ver o comentário lá para o porquê.
export type { Marca, TipoPeca }

/** As duas tabelas de catálogo têm a mesma forma: id, nome e nome_normalizado único. */
type TabelaCatalogo = 'marcas' | 'tipos_peca'
type Registro = { id: string; nome: string }

async function listarCatalogo(
  tabela: TabelaCatalogo,
  rotulo: string,
  mensagemErro: string,
): Promise<Registro[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from(tabela).select('id, nome').order('nome')

  if (error) {
    console.error(`${rotulo}:`, error.message)
    throw new Error(mensagemErro)
  }

  return data ?? []
}

async function inserirNoCatalogo(
  tabela: TabelaCatalogo,
  rotulo: string,
  nome: string,
  mensagens: { jaCadastrado: string; falha: string },
): Promise<{ registro?: Registro; erro?: string }> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from(tabela).insert({ nome }).select('id, nome').single()

  if (!error) {
    revalidatePath('/estoque')
    return { registro: data }
  }

  if (error.code === '23505') {
    const { data: existente, error: erroSelect } = await supabase
      .from(tabela).select('id, nome')
      .eq('nome_normalizado', normalizar(nome))
      .single()

    if (existente) return { registro: existente }
    console.error(`${rotulo}/fallback:`, erroSelect?.message ?? 'sem linha encontrada')
    return { erro: mensagens.jaCadastrado }
  }

  console.error(`${rotulo}:`, error.code, error.message)
  return { erro: mensagens.falha }
}

export async function listarMarcas(): Promise<Marca[]> {
  return listarCatalogo('marcas', 'listarMarcas', 'Não foi possível carregar as marcas.')
}

export async function listarTipos(): Promise<TipoPeca[]> {
  return listarCatalogo('tipos_peca', 'listarTipos', 'Não foi possível carregar os tipos de peça.')
}

/**
 * Cria uma marca, mas antes procura uma quase idêntica que já exista.
 *
 * Quando `confirmado` e há um parecido, nada é gravado e a sugestão
 * volta para a tela perguntar se o usuário quer mesmo criar a nova marca.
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

  const { registro, erro } = await inserirNoCatalogo('marcas', 'criarMarca', limpo, {
    jaCadastrado: 'Marca já cadastrada.',
    falha: 'Não foi possível cadastrar a marca.',
  })

  return erro ? { erro } : { marca: registro }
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

  const { registro, erro } = await inserirNoCatalogo('tipos_peca', 'acharOuCriarTipo', limpo, {
    jaCadastrado: 'Tipo já cadastrado.',
    falha: 'Não foi possível cadastrar o tipo de peça.',
  })

  return erro ? { erro } : { tipo: registro }
}


//Junta uma marca duplicada na correta
export async function fundirMarcas(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha duas marcas diferentes.' }

  return executarRpc(
    'fundirMarcas',
    'fundir_marcas',
    { p_origem: origemId, p_destino: destinoId },
    { erro: 'Não foi possível fundir as marcas.', revalidar: TELAS_ESTOQUE },
  )
}

// Igual a `fundirMarcas`, mas para tipos de peças os apelidos também migram
export async function fundirTipos(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha dois tipos diferentes.' }

  return executarRpc(
    'fundirTipos',
    'fundir_tipos',
    { p_origem: origemId, p_destino: destinoId },
    { erro: 'Não foi possível fundir os tipos.', revalidar: TELAS_ESTOQUE },
  )
}
