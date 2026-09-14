'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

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
