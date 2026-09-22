import { criarClienteBrowser } from '@/lib/supabase/client'
import type { Resposta } from './responder'
import type { Mensagem } from './tipos'

/**
 * Manda a pergunta para a Edge Function do Supabase.
 *
 * Não é server action por um motivo medido: a função do Netlify morre em 10s
 * (plano Free) e uma conversa leva de 30s a 90s. A Edge Function tem 150s. Esse
 * era o bug em que a tela dizia "Não deu para falar com o servidor".
 *
 * `functions.invoke` já manda o JWT da sessão; a função monta o cliente Supabase
 * com ele, então a RLS vale igual valia na action.
 */
export async function conversar(historico: Mensagem[], texto: string): Promise<Resposta> {
  const supabase = criarClienteBrowser()

  const { data, error } = await supabase.functions.invoke<Resposta>('assistente', {
    body: { historico, texto },
  })

  if (error) {
    // A função responde 200 mesmo quando a CONVERSA falhou — ali o motivo vem
    // em `{ erro }`. Cair aqui significa status fora do 2xx: sessão recusada,
    // pedido malformado, ou a função fora do ar. Os dois primeiros trazem a
    // frase certa no corpo, e é ela que a pessoa precisa ler.
    const doCorpo = await fraseDoCorpo(error)
    if (doCorpo) return { erro: doCorpo }

    // Sem corpo legível é queda de verdade (rede, DNS, função derrubada). Sobe
    // para o `catch` da tela em vez de virar uma frase inventada aqui.
    throw error
  }

  if (!data) throw new Error('A função do assistente respondeu vazio.')

  return data
}

/** A frase que a própria função mandou, quando ela mandou alguma. */
async function fraseDoCorpo(error: unknown): Promise<string | null> {
  const contexto = (error as { context?: unknown }).context
  if (!(contexto instanceof Response)) return null

  try {
    const corpo = await contexto.json()
    return typeof corpo?.erro === 'string' ? corpo.erro : null
  } catch {
    // Corpo não-JSON (HTML de gateway, resposta truncada): não há frase a
    // mostrar. Devolver null faz o chamador tratar como queda, que é o que é.
    return null
  }
}
