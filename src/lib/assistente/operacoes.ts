import 'server-only'
import { criarClienteServidor } from '@/lib/supabase/server'

type OperacaoResumida = {
  id: string
  criadoEm: string
  acao: string
  resumo: string
  reversivel: boolean
  desfeita: boolean
}

/**
 * As últimas operações do assistente, para ele saber o que oferecer quando a
 * pessoa disser "desfaz o que você fez".
 *
 * É a única fonte de verdade do desfazer o histórico da conversa não serve,
 * porque o modelo não tem como lembrar corretamente o valor que estava lá.
 */
export async function listarOperacoesRecentes(limite = 10): Promise<OperacaoResumida[]> {
  const supabase = await criarClienteServidor()

  const { data, error } = await supabase
    .from('operacoes_assistente')
    .select('id, criado_em, acao, resumo, reversivel, desfeita_em')
    .neq('acao', 'desfazer')
    .order('criado_em', { ascending: false })
    .limit(limite)

  if (error) {
    console.error('listarOperacoesRecentes:', error.message)
    throw new Error('Não foi possível carregar o histórico do assistente.')
  }

  type Bruto = {
    id: string; criado_em: string; acao: string
    resumo: string; reversivel: boolean; desfeita_em: string | null
  }

  return ((data ?? []) as Bruto[]).map((o) => ({
    id: o.id,
    criadoEm: o.criado_em,
    acao: o.acao,
    resumo: o.resumo,
    reversivel: o.reversivel,
    desfeita: o.desfeita_em !== null,
  }))
}
