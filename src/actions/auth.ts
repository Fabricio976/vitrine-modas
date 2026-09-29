'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type EstadoLogin = { erro: string }

/**
 * Traduz o erro do Supabase pra mensagem visível.
 *
 * error.code (não error.message) é o campo estável — confirmado no JSDoc do
 * próprio SDK instalado (GoTrueClient.d.ts) e na união de tipos em
 * lib/error-codes.d.ts.
 */
function mensagemDeErroLogin(erro: unknown): string {
  const codigo = (erro as { code?: unknown } | null)?.code

  // "Senha incorreta" só para o código que diz isso. Supabase sem resposta
  // (AuthRetryableFetchError, sem code) ou código novo não são senha errada:
  // tratá-los assim fazia a atendente redigitar a senha certa até o bloqueio.
  // Uma mensagem só para os dois: é server action, então se ela rodou a
  // internet da loja está de pé — quem não alcançou o Supabase foi o servidor.
  if (codigo === 'invalid_credentials') return 'E-mail ou senha incorretos.'
  if (codigo === 'email_not_confirmed') {
    return 'E-mail ainda não confirmado. Peça para a dona da loja confirmar seu acesso.'
  }
  if (codigo === 'user_banned') {
    return 'Conta bloqueada. Fale com a dona da loja.'
  }
  if (codigo === 'over_request_rate_limit' || codigo === 'over_email_send_rate_limit') {
    return 'Muitas tentativas seguidas. Aguarde um pouco e tente de novo.'
  }

  console.error('entrar: falha de login não tratada —', erro)
  return 'Não foi possível entrar agora. Tente de novo em instantes.'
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
  await supabase.auth.signOut({ scope: 'local' })
  revalidatePath('/', 'layout')
  redirect('/login')
}
