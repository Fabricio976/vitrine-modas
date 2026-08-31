'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type EstadoLogin = { erro: string }

/**
 * Traduz o erro do Supabase pra mensagem visível. Só distingue os códigos
 * onde a causa muda o que a pessoa deveria fazer — os demais (incluindo
 * senha errada e qualquer código não mapeado) caem na mesma mensagem
 * genérica de propósito: 'invalid_credentials' fica genérico porque
 * distinguir "e-mail não existe" de "senha errada" vazaria quais contas
 * existem; um código desconhecido cai no genérico em vez de mostrar o
 * `error.message` cru do Supabase, que pode conter detalhe interno.
 *
 * error.code (não error.message) é o campo estável — confirmado no JSDoc do
 * próprio SDK instalado (GoTrueClient.d.ts) e na união de tipos em
 * lib/error-codes.d.ts.
 */
function mensagemDeErroLogin(erro: unknown): string {
  const codigo = (erro as { code?: unknown } | null)?.code

  if (codigo === 'email_not_confirmed') {
    return 'E-mail ainda não confirmado. Peça para a dona da loja confirmar seu acesso.'
  }
  if (codigo === 'user_banned') {
    return 'Conta bloqueada. Fale com a dona da loja.'
  }
  if (codigo === 'over_request_rate_limit' || codigo === 'over_email_send_rate_limit') {
    return 'Muitas tentativas seguidas. Aguarde um pouco e tente de novo.'
  }
  return 'E-mail ou senha incorretos.'
}

export async function entrar(_estadoAnterior: EstadoLogin, formData: FormData): Promise<EstadoLogin> {
  const email = String(formData.get('email') ?? '').trim()
  const senha = String(formData.get('senha') ?? '')

  if (!email || !senha) return { erro: 'Informe e-mail e senha.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha })

  if (error) return { erro: mensagemDeErroLogin(error) }

  revalidatePath('/', 'layout')
  redirect('/')
}

export async function sair() {
  const supabase = await criarClienteServidor()
  // scope 'local': sai só deste aparelho. O padrão do Supabase é 'global', que
  // invalidaria a sessão em TODOS os aparelhos — e a loja usa uma conta só com
  // duas pessoas logadas ao mesmo tempo (dono conferindo estoque, atendente
  // vendendo). Com o padrão, o dono saindo derrubaria a atendente no meio da
  // venda e o carrinho, que não é persistido, iria junto.
  await supabase.auth.signOut({ scope: 'local' })
  revalidatePath('/', 'layout')
  redirect('/login')
}
