'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import { executarRpcComDados, TELAS_ESTOQUE, type Traducao } from './rpc'
import { conversarComGemini } from '@/lib/assistente/conversa'
import { fonteNext } from '@/lib/assistente/fonte-next'
import {
  classificarFalha, motivoDominante, MENSAGEM_DA_FALHA, NenhumModeloRespondeu,
} from '@/lib/assistente/falhas'
import type {
  Mensagem, PayloadCustoEstimado, PayloadEdicao, PayloadSaldo, Proposta,
} from '@/lib/assistente/tipos'

const TETO_ITENS = 50

const TRADUCOES: Traducao[] = [
  ['mudou desde a proposta',
    'Uma das peças mudou depois que a lista foi montada (venda ou outra correção). '
    + 'Peça a lista de novo para conferir antes de aplicar.'],
  ['nao encontrada ou inativa',
    'Uma das peças saiu do cadastro nesse meio tempo. Peça a lista de novo.'],
  ['teto de 50 itens', `Essa mudança pega peças demais de uma vez (máximo ${TETO_ITENS}).`],
  ['ja foi desfeita', 'Essa operação já tinha sido desfeita.'],
  ['nao pode ser desfeita',
    'Essa operação não tem desfazer — junção de peças e distribuição de grade não voltam.'],
  ['saldo negativo', 'Desfazer deixaria alguma peça com saldo negativo. Corrija o saldo à mão.'],
  ['custo invalido', 'O custo calculado saiu inválido. Confira o preço da peça.'],
  ['custo da peca',
    'O custo de alguma peça mudou depois da estimativa — provavelmente entrou uma nota. '
    + 'Esse desfazer apagaria custo real, então não foi feito.'],
]

/** Só quem tem sessão conversa. A checagem vem ANTES da chamada ao Gemini de
 * propósito: sem ela, um estranho sem credenciais não escreveria no banco (a
 * RLS barra), mas queimaria a cota da API. */
async function exigirSessao(): Promise<{ erro?: string }> {
  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: 'Sessão expirada. Entre de novo para usar o assistente.' }
  return {}
}

export async function conversar(
  historico: Mensagem[],
  texto: string,
): Promise<{ erro?: string; resposta?: string; propostas?: Proposta[] }> {
  const sessao = await exigirSessao()
  if (sessao.erro) return { erro: sessao.erro }

  if (!texto.trim()) return { erro: 'Escreva o que você quer mudar.' }

  try {
    const { resposta, propostas } = await conversarComGemini(historico, texto, fonteNext)
    return { resposta, propostas }
  } catch (e) {
    // A causa real fica no log do servidor; a tela recebe uma frase que a
    // pessoa no balcão entende. O que não pode é a falha virar silêncio.
    const causa = e instanceof Error ? e.message : String(e)
    console.error('conversar:', causa)

    // Quando a fila inteira falhou, cada modelo tem o seu motivo e quem
    // escolhe é `motivoDominante` — uma regex na mensagem junta pegaria o
    // primeiro que casasse, que não é o que a pessoa precisa saber.
    const motivo = e instanceof NenhumModeloRespondeu
      ? motivoDominante(e.motivos)
      : classificarFalha(causa)

    return { erro: MENSAGEM_DA_FALHA[motivo] }
  }
}

/**
 * Aplica a proposta confirmada.
 *
 * Este caminho NÃO passa pelo modelo: ele é disparado pelo toque da pessoa
 * sobre uma lista de ids reais. É o que mantém qualquer texto que o assistente
 * tenha lido — de PDF de fornecedor, de página web — longe da escrita.
 */
export async function aplicarProposta(
  proposta: Proposta,
  itemIdsSelecionados: string[],
  pedido: string,
): Promise<{ erro?: string; operacaoId?: string }> {
  const sessao = await exigirSessao()
  if (sessao.erro) return { erro: sessao.erro }

  const selecionados = new Set(itemIdsSelecionados)

  switch (proposta.acao) {
    case 'desfazer': {
      const [p] = proposta.payload as { desfazerOperacaoId: string }[]
      if (!p?.desfazerOperacaoId) return { erro: 'Não sei qual operação desfazer.' }

      return chamar('desfazer_operacao_assistente', { p_operacao_id: p.desfazerOperacaoId })
    }

    case 'editar_cadastro': {
      const itens = (proposta.payload as PayloadEdicao[])
        .filter((p) => selecionados.has(p.itemId))
      const invalido = validarQuantidade(itens.length)
      if (invalido) return { erro: invalido }

      return chamar('aplicar_edicao_cadastro_assistente', {
        p_itens: itens.map((p) => ({
          item_id: p.itemId,
          marca_id: p.marcaId, tipo_id: p.tipoId, preco: p.preco,
          marca_id_visto: p.marcaIdVisto, tipo_id_visto: p.tipoIdVisto,
          preco_visto: p.precoVisto,
        })),
        p_pedido: pedido,
        p_resumo: proposta.resumo,
      })
    }

    case 'estimar_custo': {
      const itens = (proposta.payload as PayloadCustoEstimado[])
        .filter((p) => selecionados.has(p.itemId))
      const invalido = validarQuantidade(itens.length)
      if (invalido) return { erro: invalido }

      return chamar('aplicar_custo_estimado_assistente', {
        p_itens: itens.map((p) => ({ item_id: p.itemId, custo: p.custo })),
        p_pedido: pedido,
        p_resumo: proposta.resumo,
      })
    }

    case 'ajustar_saldo': {
      const itens = (proposta.payload as PayloadSaldo[])
        .filter((p) => selecionados.has(p.itemId))
      const invalido = validarQuantidade(itens.length)
      if (invalido) return { erro: invalido }

      return chamar('aplicar_ajuste_saldo_assistente', {
        p_itens: itens.map((p) => ({
          item_id: p.itemId, novo_saldo: p.novoSaldo, saldo_visto: p.saldoVisto,
        })),
        p_pedido: pedido,
        p_resumo: proposta.resumo,
      })
    }

    case 'excluir': {
      const ids = (proposta.payload as string[]).filter((id) => selecionados.has(id))
      const invalido = validarQuantidade(ids.length)
      if (invalido) return { erro: invalido }

      return chamar('aplicar_exclusao_assistente', {
        p_item_ids: ids, p_pedido: pedido, p_resumo: proposta.resumo,
      })
    }

    case 'criar': {
      const itens = proposta.payload as Record<string, unknown>[]
      const invalido = validarQuantidade(itens.length)
      if (invalido) return { erro: invalido }

      return chamar('aplicar_entrada_assistente', {
        p_itens: itens.map((p) => ({
          marca_id: p.marcaId, tipo_id: p.tipoId, tamanho: p.tamanho,
          preco: p.preco, quantidade: p.quantidade, custo: p.custo ?? null,
        })),
        p_pedido: pedido,
        p_resumo: proposta.resumo,
      })
    }

    case 'distribuir': {
      const [p] = proposta.payload as {
        itemId: string; distribuicao: { tamanho: string; quantidade: number }[]
      }[]
      if (!p) return { erro: 'Nada para distribuir.' }

      return chamar('aplicar_distribuicao_assistente', {
        p_item_id: p.itemId,
        p_distribuicao: p.distribuicao,
        p_pedido: pedido,
        p_resumo: proposta.resumo,
      })
    }

    case 'fundir': {
      const [p] = proposta.payload as {
        alvo: string; origemId: string; destinoId: string
      }[]
      if (!p) return { erro: 'Nada para juntar.' }

      return chamar('aplicar_fusao_assistente', {
        p_alvo: p.alvo, p_origem: p.origemId, p_destino: p.destinoId,
        p_pedido: pedido, p_resumo: proposta.resumo,
      })
    }

    default:
      return { erro: 'Não sei aplicar esse tipo de mudança.' }
  }
}

export async function desfazerOperacao(operacaoId: string): Promise<{ erro?: string }> {
  const sessao = await exigirSessao()
  if (sessao.erro) return { erro: sessao.erro }

  const { erro } = await chamar('desfazer_operacao_assistente', { p_operacao_id: operacaoId })
  return erro ? { erro } : {}
}

function validarQuantidade(quantos: number): string | null {
  if (quantos === 0) return 'Nenhuma peça selecionada.'
  if (quantos > TETO_ITENS) {
    return `Essa mudança pega peças demais de uma vez (máximo ${TETO_ITENS}).`
  }
  return null
}

async function chamar(
  rpc: string,
  parametros: Record<string, unknown>,
): Promise<{ erro?: string; operacaoId?: string }> {
  const { erro, dados } = await executarRpcComDados<string>(
    'assistente',
    rpc,
    parametros,
    {
      erro: 'Não foi possível aplicar a mudança.',
      revalidar: TELAS_ESTOQUE,
      traducoes: TRADUCOES,
    },
  )

  return erro ? { erro } : { operacaoId: dados }
}
