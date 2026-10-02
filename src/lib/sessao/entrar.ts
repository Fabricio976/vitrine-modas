import { criarClienteBrowser } from '@/lib/supabase/client'
import { classificarErroSessao } from '@/lib/sessao/portao'

export type EstadoLogin = { erro: string }

function mensagemDeErroLogin(erro: unknown): string {
  const codigo = (erro as { code?: unknown } | null)?.code

  // "Senha incorreta" só para o código que diz isso. Supabase sem resposta ou
  // código novo não são senha errada: tratá-los assim fazia a atendente
  // redigitar a senha certa até o bloqueio.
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
  // O login roda no celular, então sem resposta quase sempre é a internet da
  // loja. Supabase fora do ar (502/503/504) chega com o mesmo erro, por isso a
  // mensagem fala em servidor e só sugere a internet.
  if (classificarErroSessao(erro) === 'rede') {
    return 'Sem conexão com o servidor. Confira a internet da loja e tente de novo.'
  }

  console.error('entrar: falha de login não tratada —', erro)
  return 'Não foi possível entrar agora. Tente de novo em instantes.'
}

/**
 * Roda no navegador, não como server action: o Supabase limita as tentativas
 * de login por IP de quem chama
 */
export async function entrar(_estadoAnterior: EstadoLogin, formData: FormData): Promise<EstadoLogin> {
  const email = String(formData.get('email') ?? '').trim()
  const senha = String(formData.get('senha') ?? '')

  if (!email || !senha) return { erro: 'Informe e-mail e senha.' }

  const { error } = await criarClienteBrowser().auth.signInWithPassword({ email, password: senha })
  if (error) return { erro: mensagemDeErroLogin(error) }

  // Página inteira, não navegação do router: a guarda de sessão e o
  // sincronizador do layout rodaram ao abrir o /login sem sessão e só enxergam
  // a sessão nova remontando — aí a fila de vendas pendente sobe na hora.
  // replace tira o login do histórico: o Voltar não reabre o formulário.
  window.location.replace('/')
  return new Promise<never>(() => {})
}
