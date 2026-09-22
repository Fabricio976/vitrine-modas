import type { LinhaEstoque, PecaSemCusto } from '@/lib/estoque/tipos.ts'
import { acharColisao } from '@/lib/estoque/colisao.ts'
import {
  IMPOSTO_ESTIMATIVA, MARGEM_ESTIMATIVA, estimarCustoPorPreco,
} from '@/lib/estoque/preco.ts'
import { formatarReal } from '@/lib/moeda.ts'
import { plural } from '@/lib/plural.ts'
import type {
  FonteWeb, ItemProposta, PayloadCustoEstimado, PayloadEdicao, PayloadSaldo, Proposta,
} from './tipos.ts'

function descreverPeca(item: LinhaEstoque): string {
  const tamanho = item.tamanho ?? 'sem tamanho'
  return `${item.marca} · ${item.tipo} · ${tamanho} · R$ ${formatarReal(item.preco)}`
}

type AlvoEdicao = {
  marcaId?: string
  marcaNome?: string
  tipoId?: string
  tipoNome?: string
  preco?: number
}

/**
 * Monta a proposta de correção de cadastro.
 *
 * Item que não muda em nada fica de fora — proposta com linha "de X para X"
 * faria a pessoa confirmar uma escrita que não tem motivo para existir.
 */
export function montarPropostaEdicao(entrada: {
  itens: LinhaEstoque[]
  todosOsItens: LinhaEstoque[]
  alvo: AlvoEdicao
  fonteWeb?: FonteWeb[] | null
}): Proposta {
  const { itens, todosOsItens, alvo } = entrada

  const linhas: ItemProposta[] = []
  const payload: PayloadEdicao[] = []
  let alguemFunde = false

  for (const item of itens) {
    const marcaId = alvo.marcaId ?? item.marcaId
    const tipoId = alvo.tipoId ?? item.tipoId
    const preco = alvo.preco ?? item.preco
    const marcaNome = alvo.marcaId ? (alvo.marcaNome ?? '') : item.marca
    const tipoNome = alvo.tipoId ? (alvo.tipoNome ?? '') : item.tipo

    const mudou =
      marcaId !== item.marcaId || tipoId !== item.tipoId || preco !== item.preco
    if (!mudou) continue

    // acharColisao enxerga só o que foi carregado; o Postgres decide de fato
    // (editar_item_estoque funde de qualquer jeito). Aqui serve para avisar.
    const colisao = acharColisao(todosOsItens, {
      marcaId, tipo: tipoNome, tamanho: item.tamanho, preco, ignorarId: item.id,
    })
    const fundeCom = colisao ? descreverPeca(colisao) : null
    if (fundeCom) alguemFunde = true

    const descricao = descreverPeca(item)
    const comum = { itemId: item.id, descricao, fundeCom }

    if (marcaId !== item.marcaId) {
      linhas.push({ ...comum, campo: 'marca', de: item.marca, para: marcaNome })
    }
    if (tipoId !== item.tipoId) {
      linhas.push({ ...comum, campo: 'tipo', de: item.tipo, para: tipoNome })
    }
    if (preco !== item.preco) {
      linhas.push({
        ...comum, campo: 'preço',
        de: formatarReal(item.preco), para: formatarReal(preco),
      })
    }

    payload.push({
      itemId: item.id,
      marcaId, tipoId, preco,
      marcaIdVisto: item.marcaId,
      tipoIdVisto: item.tipoId,
      precoVisto: item.preco,
    })
  }

  return {
    acao: 'editar_cadastro',
    resumo: resumir(payload.length, descreverAlvo(alvo)),
    reversivel: !alguemFunde,
    itens: linhas,
    payload,
    fonteWeb: entrada.fonteWeb ?? null,
  }
}

// Monta a proposta de correção de saldo. 
export function montarPropostaSaldo(entrada: {
  itens: LinhaEstoque[]
  novoSaldo: number
  fonteWeb?: FonteWeb[] | null
}): Proposta {
  const linhas: ItemProposta[] = []
  const payload: PayloadSaldo[] = []

  for (const item of entrada.itens) {
    if (item.saldo === entrada.novoSaldo) continue

    linhas.push({
      itemId: item.id,
      descricao: descreverPeca(item),
      campo: 'saldo',
      de: String(item.saldo),
      para: String(entrada.novoSaldo),
      fundeCom: null,
    })

    payload.push({
      itemId: item.id,
      novoSaldo: entrada.novoSaldo,
      saldoVisto: item.saldo,
    })
  }

  return {
    acao: 'ajustar_saldo',
    resumo: resumir(payload.length, `saldo para ${entrada.novoSaldo}`),
    reversivel: true,
    itens: linhas,
    payload,
    fonteWeb: entrada.fonteWeb ?? null,
  }
}

/**
 * Estimativa de custo para peça que entrou fora de nota.
 *
 * A conta é feita AQUI, sobre o preço lido do banco. O modelo escolhe as peças
 * e, se quiser, a margem e o imposto — mas não multiplica nada: ele erra
 * aritmética, e este número entra direto no cálculo de lucro da loja.
 *
 * A tela mostra "(estimado)" em cada linha porque é isso que a pessoa está
 * confirmando: um número deduzido do preço de etiqueta, não um custo medido.
 */
export function montarPropostaCustoEstimado(entrada: {
  itens: PecaSemCusto[]
  margem?: number
  imposto?: number
}): Proposta {
  const margem = entrada.margem ?? MARGEM_ESTIMATIVA
  const imposto = entrada.imposto ?? IMPOSTO_ESTIMATIVA

  const linhas: ItemProposta[] = []
  const payload: PayloadCustoEstimado[] = []

  for (const item of entrada.itens) {
    const custo = estimarCustoPorPreco(item.preco, margem, imposto)
    const tamanho = item.tamanho ?? 'sem tamanho'

    linhas.push({
      itemId: item.itemId,
      descricao:
        `${item.marca} · ${item.tipo} · ${tamanho} · R$ ${formatarReal(item.preco)}`,
      campo: 'custo',
      de: 'sem custo',
      para: `R$ ${formatarReal(custo)} (estimado)`,
      fundeCom: null,
    })

    payload.push({ itemId: item.itemId, custo })
  }

  return {
    acao: 'estimar_custo',
    resumo: resumir(
      payload.length,
      `custo estimado pelo preço (margem ${margem}%, imposto ${imposto}%)`,
    ),
    reversivel: true,
    itens: linhas,
    payload,
    fonteWeb: null,
  }
}

function resumir(quantas: number, oQue: string): string {
  return `${plural(quantas, 'peça', 'peças')}: ${oQue}`
}

function descreverAlvo(alvo: AlvoEdicao): string {
  const partes: string[] = []
  if (alvo.marcaId) partes.push(`marca ${alvo.marcaNome ?? ''}`.trim())
  if (alvo.tipoId) partes.push(`tipo ${alvo.tipoNome ?? ''}`.trim())
  if (alvo.preco !== undefined) partes.push(`preço R$ ${formatarReal(alvo.preco)}`)
  return partes.join(', ')
}

export function montarPropostaExclusao(entrada: { itens: LinhaEstoque[] }): Proposta {
  const linhas: ItemProposta[] = entrada.itens.map((item) => ({
    itemId: item.id,
    descricao: descreverPeca(item),
    campo: 'peça',
    de: `no estoque (${item.saldo})`,
    para: 'excluída',
    fundeCom: null,
  }))

  return {
    acao: 'excluir',
    resumo: resumir(linhas.length, 'sair do cadastro'),
    reversivel: true,
    itens: linhas,
    payload: entrada.itens.map((i) => i.id),
    fonteWeb: null,
  }
}


export function montarPropostaEntrada(entrada: {
  marcaId: string
  tipoId: string
  marcaNome: string
  tipoNome: string
  tamanho: string | null
  preco: number
  quantidade: number
}): Proposta {
  const tamanho = entrada.tamanho ?? 'sem tamanho'
  const descricao =
    `${entrada.marcaNome} · ${entrada.tipoNome} · ${tamanho} · R$ ${formatarReal(entrada.preco)}`

  return {
    acao: 'criar',
    resumo: `${plural(entrada.quantidade, 'peça', 'peças')} nova${entrada.quantidade === 1 ? '' : 's'}`,
    reversivel: true,
    itens: [{
      itemId: '',
      descricao,
      campo: 'peça',
      de: 'não existe',
      para: `entra com ${plural(entrada.quantidade, 'unidade')}`,
      fundeCom: null,
    }],
    payload: [{
      marcaId: entrada.marcaId,
      tipoId: entrada.tipoId,
      tamanho: entrada.tamanho,
      preco: entrada.preco,
      quantidade: entrada.quantidade,
      custo: null,
    }],
    fonteWeb: null,
  }
}

export function montarPropostaDistribuicao(entrada: {
  item: LinhaEstoque
  distribuicao: { tamanho: string; quantidade: number }[]
}): Proposta {
  const detalhe = entrada.distribuicao.map((d) => `${d.quantidade} ${d.tamanho}`).join(', ')

  return {
    acao: 'distribuir',
    resumo: `grade sortida vira ${detalhe}`,
    reversivel: false,
    itens: [{
      itemId: entrada.item.id,
      descricao: descreverPeca(entrada.item),
      campo: 'grade',
      de: `${entrada.item.saldo} sem tamanho`,
      para: detalhe,
      fundeCom: null,
    }],
    payload: [{ itemId: entrada.item.id, distribuicao: entrada.distribuicao }],
    fonteWeb: null,
  }
}

export function montarPropostaFusao(entrada: {
  alvo: 'marca' | 'tipo'
  origemId: string
  destinoId: string
  origemNome: string
  destinoNome: string
  pecasAfetadas: number
}): Proposta {
  return {
    acao: 'fundir',
    resumo:
      `${entrada.alvo} "${entrada.origemNome}" vira "${entrada.destinoNome}" `
      + `(${plural(entrada.pecasAfetadas, 'peça', 'peças')})`,
    reversivel: false,
    itens: [{
      itemId: entrada.origemId,
      descricao: `${plural(entrada.pecasAfetadas, 'peça', 'peças')} de "${entrada.origemNome}"`,
      campo: entrada.alvo,
      de: entrada.origemNome,
      para: entrada.destinoNome,
      fundeCom: null,
    }],
    payload: [{
      alvo: entrada.alvo, origemId: entrada.origemId, destinoId: entrada.destinoId,
    }],
    fonteWeb: null,
  }
}

export function montarPropostaDesfazer(entrada: {
  operacaoId: string
  resumo: string
}): Proposta {
  return {
    acao: 'desfazer',
    resumo: `desfazer: ${entrada.resumo}`,
    reversivel: false,
    itens: [{
      itemId: entrada.operacaoId,
      descricao: entrada.resumo,
      campo: 'operação',
      de: 'aplicada',
      para: 'desfeita',
      fundeCom: null,
    }],
    payload: [{ desfazerOperacaoId: entrada.operacaoId }],
    fonteWeb: null,
  }
}
