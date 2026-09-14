import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

// Sem 'use server' de propósito: este arquivo não expõe endpoint nenhum, é o
// miolo compartilhado das actions que expõem. Um arquivo 'use server' também
// não poderia exportar as constantes de rota abaixo.

/** Telas que qualquer mexida em peça/saldo desatualiza. */
export const TELAS_ESTOQUE = ['/estoque', '/']

/**
 * Traduz uma falha específica do Postgres para a frase que a loja entende.
 * O par é [trecho da mensagem do banco, texto mostrado na tela].
 */
export type Traducao = [trecho: string, texto: string]

type Opcoes = {
  /** Mensagem mostrada quando nada mais específico casa. */
  erro: string
  revalidar?: string[]
  traducoes?: Traducao[]
}

/**
 * Chama uma RPC de escrita, registra a falha real no log do servidor e devolve
 * para a tela uma mensagem que a pessoa no balcão entende.
 *
 * O `console.error` com a mensagem crua do Postgres é o que impede isto de
 * virar falha escondida: a tela mostra o texto amigável, mas a causa real fica
 * registrada em vez de desaparecer.
 */
export async function executarRpcComDados<T>(
  rotulo: string,
  nome: string,
  parametros: Record<string, unknown>,
  opcoes: Opcoes,
): Promise<{ erro?: string; dados?: T }> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.rpc(nome, parametros)

  if (error) {
    console.error(`${rotulo}:`, error.message)
    const traducao = opcoes.traducoes?.find(([trecho]) => error.message.includes(trecho))
    return { erro: traducao ? traducao[1] : opcoes.erro }
  }

  for (const caminho of opcoes.revalidar ?? []) revalidatePath(caminho)
  return { dados: data as T }
}

/** Igual, para as RPCs cujo retorno não interessa a quem chama. */
export async function executarRpc(
  rotulo: string,
  nome: string,
  parametros: Record<string, unknown>,
  opcoes: Opcoes,
): Promise<{ erro?: string }> {
  const { erro } = await executarRpcComDados(rotulo, nome, parametros, opcoes)
  return erro ? { erro } : {}
}
