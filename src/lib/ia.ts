import { FinishReason, type GenerateContentResponse } from '@google/genai'

/**
 * Os modelos do Gemini usados no app, em ordem de preferência.
 *
 * Existe fila de reserva porque, medido contra a API real em 2026-09-18, o
 * modelo principal passou a devolver 503 ("This model is currently
 * experiencing high demand") em série — e nessa hora a loja fica sem
 * assistente por um motivo que não tem nada a ver com a loja.
 *
 * A troca acontece só em falha de DISPONIBILIDADE (503, 429, timeout). Erro de
 * argumento, de autorização ou bug nosso continua estourando: trocar de modelo
 * nesses casos esconderia o problema em vez de resolver.
 *
 * O reserva é um flash normal, não um lite: medido em 2026-09-21, o
 * `gemini-3.5-flash-lite` levou 28,7 segundos para responder "ok" a uma
 * pergunta de três palavras. Modelo que demora isso à toa não socorre
 * ninguém — derruba o relógio antes de terminar qualquer pergunta de
 * verdade, que precisa de várias idas de ferramenta.
 *
 * `GEMINI_MODELO` e `GEMINI_MODELO_RESERVA` permitem apontar para outro modelo
 * sem mexer em código, que é o que se quer numa emergência.
 */
export const MODELO_GEMINI = process.env.GEMINI_MODELO ?? 'gemini-3.6-flash'

const MODELO_RESERVA = process.env.GEMINI_MODELO_RESERVA ?? 'gemini-3.5-flash'

export const MODELOS_GEMINI: string[] =
  MODELO_RESERVA === MODELO_GEMINI ? [MODELO_GEMINI] : [MODELO_GEMINI, MODELO_RESERVA]

/**
 * Por que o modelo não devolveu texto.
 *
 * Sem isto, resposta barrada pelo filtro de segurança ou cortada no limite de
 * tokens virava sucesso vazio — balão em branco no assistente, busca na web
 * "sem nada a dizer", nota fiscal "sem itens" —, sem rastro na tela nem no log.
 */
export function motivoDeRespostaVazia(resposta: GenerateContentResponse): string {
  const barrado = resposta.promptFeedback?.blockReason
  if (barrado) {
    const detalhe = resposta.promptFeedback?.blockReasonMessage ?? ''
    return `Pedido barrado pelo filtro do modelo (${barrado}). ${detalhe}`.trim()
  }

  const motivo = resposta.candidates?.[0]?.finishReason
  if (motivo && motivo !== FinishReason.STOP) {
    return `Modelo parou sem responder (${motivo}).`
  }

  return 'Modelo devolveu resposta vazia.'
}
