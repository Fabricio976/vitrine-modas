import type { SupabaseClient } from '@supabase/supabase-js'
import type { FonteDeDados, OperacaoResumida } from '@/lib/assistente/fonte-dados.ts'
import type { LinhaEstoque, PecaSemCusto } from '@/lib/estoque/tipos.ts'
import type { Marca, TipoPeca } from '@/lib/catalogo/tipos.ts'
import { pesquisarNaWeb } from '@/lib/assistente/busca-web.ts'

/**
 * A `FonteDeDados` servida pela Edge Function, espelhando as queries das server
 * actions do Next (`@/actions/estoque`, `@/actions/catalogo`).
 *
 * É a ÚNICA parte do assistente reescrita para o Deno, e só porque o acesso ao
 * banco no Next passa por `criarClienteServidor`, que depende de `next/headers`.
 * Todo o resto — filtro, montagem de proposta, classificação de falha, a
 * conversa inteira — é o mesmo código, importado de `src/`.
 *
 * O `cliente` chega montado com o JWT de quem está usando o app, então a RLS
 * vale aqui exatamente como valia na server action. Nada de `service_role`.
 *
 * Toda falha de leitura ESTOURA, nunca devolve lista vazia: o assistente
 * dizendo "não achei nenhuma peça" quando o banco caiu seria pior do que ele
 * dizendo que falhou — a pessoa cadastraria de novo o que já existe.
 */
export function fonteSupabase(cliente: SupabaseClient): FonteDeDados {
  async function catalogo(tabela: 'marcas' | 'tipos_peca', rotulo: string, erroMsg: string) {
    const { data, error } = await cliente.from(tabela).select('id, nome').order('nome')
    if (error) {
      console.error(`${rotulo}:`, error.message)
      throw new Error(erroMsg)
    }
    return (data ?? []) as { id: string; nome: string }[]
  }

  return {
    async listarEstoque(): Promise<LinhaEstoque[]> {
      // Sem filtro de saldo: o assistente também precisa enxergar peça zerada,
      // senão dirá que ela não existe quando pedirem para corrigir o cadastro.
      const { data, error } = await cliente
        .from('itens_estoque')
        .select(
          'id, tamanho, preco_venda, saldo, pendente_tamanho, modelo, '
          + 'marcas(id, nome), tipos_peca(id, nome), codigos_identificacao(codigo)',
        )
        .eq('ativo', true)

      if (error) {
        console.error('listarEstoque:', error.message)
        throw new Error('Não foi possível carregar o estoque.')
      }

      type Bruto = {
        id: string; tamanho: string | null; preco_venda: number; saldo: number
        pendente_tamanho: boolean; modelo: string | null
        marcas: { id: string; nome: string }; tipos_peca: { id: string; nome: string }
        codigos_identificacao: { codigo: string }[] | null
      }

      return ((data ?? []) as unknown as Bruto[]).map((r) => ({
        id: r.id,
        marca: r.marcas.nome,
        marcaId: r.marcas.id,
        tipo: r.tipos_peca.nome,
        tipoId: r.tipos_peca.id,
        modelo: r.modelo,
        tamanho: r.tamanho,
        preco: Number(r.preco_venda),
        saldo: r.saldo,
        pendenteTamanho: r.pendente_tamanho,
        codigos: (r.codigos_identificacao ?? []).map((c) => c.codigo),
      }))
    },

    listarMarcas: (): Promise<Marca[]> =>
      catalogo('marcas', 'listarMarcas', 'Não foi possível carregar as marcas.'),

    listarTipos: (): Promise<TipoPeca[]> =>
      catalogo('tipos_peca', 'listarTipos', 'Não foi possível carregar os tipos de peça.'),

    async listarPecasSemCusto(): Promise<PecaSemCusto[]> {
      // A seleção mora na view: "fora de nota" é lido do ledger de movimentos,
      // não deduzido de custo nulo.
      const { data, error } = await cliente
        .from('vw_pecas_sem_custo')
        .select('item_id, marca, tipo, tamanho, preco, saldo')
        .order('marca')

      if (error) {
        console.error('listarPecasSemCusto:', error.message)
        throw new Error('Não foi possível carregar as peças sem custo.')
      }

      type Bruto = {
        item_id: string; marca: string; tipo: string
        tamanho: string | null; preco: number; saldo: number
      }

      return ((data ?? []) as unknown as Bruto[]).map((r) => ({
        itemId: r.item_id,
        marca: r.marca,
        tipo: r.tipo,
        tamanho: r.tamanho,
        preco: Number(r.preco),
        saldo: r.saldo,
      }))
    },

    async listarOperacoesRecentes(): Promise<OperacaoResumida[]> {
      const { data, error } = await cliente
        .from('operacoes_assistente')
        .select('id, criado_em, acao, resumo, reversivel, desfeita_em')
        .neq('acao', 'desfazer')
        .order('criado_em', { ascending: false })
        .limit(10)

      if (error) {
        console.error('listarOperacoesRecentes:', error.message)
        throw new Error('Não foi possível carregar o histórico do assistente.')
      }

      type Bruto = {
        id: string; criado_em: string; acao: string
        resumo: string; reversivel: boolean; desfeita_em: string | null
      }

      return ((data ?? []) as unknown as Bruto[]).map((o) => ({
        id: o.id,
        criadoEm: o.criado_em,
        acao: o.acao,
        resumo: o.resumo,
        reversivel: o.reversivel,
        desfeita: o.desfeita_em !== null,
      }))
    },

    // Não é banco, mas é a outra coisa que as ferramentas de leitura alcançam
    // fora de si mesmas. O módulo do Next atravessa inteiro: usa só o SDK e
    // `process.env`, que o Deno também tem.
    pesquisarNaWeb,
  }
}
