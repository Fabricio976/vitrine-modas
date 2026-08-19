'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type ClienteBusca = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
}

/**
 * Busca por nome, já com o saldo devedor junto — a tela F2 mostra "deve 40,00"
 * ao lado de cada resultado, para não escolher a pessoa errada.
 */
export async function buscarClientes(termo: string): Promise<ClienteBusca[]> {
  const limpo = termo.trim()
  if (limpo.length < 2) return []

  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_saldo_cliente')
    .select('id, nome, telefone, saldo')
    .ilike('nome', `%${limpo}%`)
    .order('nome')
    .limit(20)

  if (error) {
    console.error('buscarClientes:', error.message)
    return []
  }

  return (data ?? []).map((c) => ({
    id: c.id as string,
    nome: c.nome as string,
    telefone: (c.telefone as string | null) ?? null,
    saldo: Number(c.saldo),
  }))
}

export async function criarCliente(
  nome: string,
  telefone: string,
): Promise<{ erro?: string; clienteId?: string }> {
  const nomeLimpo = nome.trim()
  if (nomeLimpo.length < 2) return { erro: 'Escreva o nome da pessoa.' }

  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: 'Sessão expirada. Entre de novo.' }

  const { data, error } = await supabase
    .from('clientes')
    .insert({
      nome: nomeLimpo,
      telefone: telefone.trim() || null,
      criado_por: user.id,
    })
    .select('id')
    .single()

  if (error) {
    console.error('criarCliente:', error.code, error.message)
    // 23505 = unique_violation no índice sobre normalizar(nome). Não é erro do
    // funcionário: alguém com esse nome já existe, e usar o cadastro existente
    // é justamente o que impede a dívida de rachar em dois.
    if (error.code === '23505') {
      return { erro: `Já existe um cadastro com o nome “${nomeLimpo}”. Busque por ele.` }
    }
    return { erro: 'Não foi possível cadastrar o cliente.' }
  }

  revalidatePath('/mais/fiado')
  return { clienteId: data!.id as string }
}
