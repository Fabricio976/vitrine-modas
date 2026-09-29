import type { LinhaEstoque, PecaSemCusto } from '@/lib/estoque/tipos.ts'
import type { Marca, TipoPeca } from '@/lib/catalogo/tipos.ts'
import type { FonteWeb } from './tipos.ts'

export type OperacaoResumida = {
  id: string
  criadoEm: string
  acao: string
  resumo: string
  reversivel: boolean
  desfeita: boolean
}

/**
 * Tudo que as ferramentas de LEITURA do assistente precisam do mundo de fora.
 *
 * Existe porque a conversa roda em dois runtimes: no Next, em desenvolvimento,
 * e numa Edge Function do Supabase (Deno) em produção — onde `'use server'` e
 * `next/headers` não existem. Em vez de duplicar a lógica de filtro e de
 * montagem de proposta em cada um, o que muda entre eles vira este parâmetro:
 * cada lado entrega a sua implementação, e `executarLeitura` não sabe qual é.
 *
 * Só leitura mora aqui. Escrita nunca passa por este caminho — ela vira
 * proposta, e aplicar é outro caminho, disparado pelo toque da pessoa.
 *
 * A busca na web entra junto, mesmo não sendo banco, porque é a outra coisa que
 * `executarLeitura` alcança fora de si mesma: mantendo-a aqui, o módulo fica
 * puro e testável com uma fonte falsa.
 */
export type FonteDeDados = {
  listarEstoque(): Promise<LinhaEstoque[]>
  listarMarcas(): Promise<Marca[]>
  listarTipos(): Promise<TipoPeca[]>
  listarPecasSemCusto(): Promise<PecaSemCusto[]>
  listarOperacoesRecentes(): Promise<OperacaoResumida[]>
  pesquisarNaWeb(consulta: string): Promise<{ texto: string; fontes: FonteWeb[] }>
}
