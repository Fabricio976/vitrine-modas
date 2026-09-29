import { conversarComGemini } from './conversa.ts'
import {
  classificarFalha, motivoDominante, MENSAGEM_DA_FALHA, NenhumModeloRespondeu,
} from './falhas.ts'
import type { FonteDeDados } from './fonte-dados.ts'
import type { Mensagem, Proposta } from './tipos.ts'

export type Resposta = { erro?: string; resposta?: string; propostas?: Proposta[] }

/**
 * Uma pergunta do assistente, do texto à resposta pronta para a tela.
 *
 * Mora fora da server action porque os DOIS transportes chamam isto: a Edge
 * Function do Supabase, que é por onde a conversa roda de verdade (o Netlify
 * mata a função aos 10s), e a action do Next, usada em desenvolvimento. O que
 * muda entre eles é como a sessão é conferida e de onde vêm os dados — não o
 * que fazer com a falha, que é esta função.
 *
 * Nenhuma falha vira silêncio nem resposta vazia: a causa real vai para o log
 * do servidor e a pessoa recebe a frase que diz o que fazer em seguida.
 */
export async function responder(
  historico: Mensagem[],
  texto: string,
  dados: FonteDeDados,
): Promise<Resposta> {
  if (!texto.trim()) return { erro: 'Escreva o que você quer mudar.' }

  try {
    const { resposta, propostas } = await conversarComGemini(historico, texto, dados)
    return { resposta, propostas }
  } catch (e) {
    const causa = e instanceof Error ? e.message : String(e)
    console.error('conversar:', causa)

    // Quando a fila inteira falhou, cada modelo tem o seu motivo e quem escolhe
    // é `motivoDominante` — uma regex na mensagem junta pegaria o primeiro que
    // casasse, que não é o que a pessoa precisa saber.
    const motivo = e instanceof NenhumModeloRespondeu
      ? motivoDominante(e.motivos)
      : classificarFalha(causa)

    return { erro: MENSAGEM_DA_FALHA[motivo] }
  }
}
