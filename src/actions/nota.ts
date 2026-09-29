'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import { executarRpcComDados, TELAS_ESTOQUE } from './rpc'
import { extrairNota } from '@/lib/nf'
import { agruparLinhas, chaveDaPeca, type LinhaConferencia } from '@/lib/nf/agrupar'
import type { TipoComAliases } from '@/lib/nf/interpretar'
import type { CabecalhoNota } from '@/lib/nf/cabecalho'
import { sugerirParecido, normalizar } from '@/lib/texto'

/**
 * De onde saiu o nome da marca, do sinal mais forte para o mais fraco. A tela
 * de confirmação usa isso para decidir o que pré-preencher: 'razao-social' é
 * palpite fraco e entra apenas como sugestão oferecida, nunca já no campo.
 */
export type OrigemMarca = 'cnpj' | 'catalogo' | 'email' | 'razao-social'

export type AnaliseNota = {
  cabecalho: CabecalhoNota
  linhas: LinhaConferencia[]
  viaIa: boolean
  jaImportada: boolean
  linhasJaLancadas: number // Linhas desta nota que a tela nao mostra mais porque uma visita anterior (importacao parcial), só mostra o que ainda nao entrou
  marcaId: string | null
  marcaNome: string | null
  origemMarca: OrigemMarca | null
}

const TAMANHO_MAXIMO = 10 * 1024 * 1024 // 10 MB
const MAXIMO_ARQUIVOS = 10

const TIPOS_ACEITOS = new Set(['application/pdf', 'text/xml', 'application/xml'])

// O iPhone manda XML com `type` vazio, então a extensão é a segunda chance. A
// checagem real do conteúdo acontece em extrairNota, pela assinatura do arquivo.
function formatoAceito(arquivo: File): boolean {
  return TIPOS_ACEITOS.has(arquivo.type) || /\.(pdf|xml)$/i.test(arquivo.name)
}

/**
 * O upload aceita vários arquivos e devolve uma análise por arquivo. Elas são conferidas e
 * confirmadas uma de cada vez: cada nota tem sua própria chave de acesso e sua
 * própria checagem de duplicata, e fundir tudo numa conferência só perderia isso.
 */
export async function analisarNotas(
  formData: FormData,
): Promise<{ analises?: AnaliseNota[]; erro?: string }> {
  const arquivos = formData.getAll('arquivos').filter((a): a is File => a instanceof File)

  if (arquivos.length === 0) return { erro: 'Anexe o PDF ou o XML da nota.' }
  if (arquivos.length > MAXIMO_ARQUIVOS) {
    return { erro: `No máximo ${MAXIMO_ARQUIVOS} arquivos por vez.` }
  }

  for (const arquivo of arquivos) {
    if (!formatoAceito(arquivo)) {
      return { erro: `"${arquivo.name}" não é um PDF nem um XML de nota.` }
    }
    if (arquivo.size > TAMANHO_MAXIMO) return { erro: `"${arquivo.name}" passa de 10 MB.` }
  }

  const resultados = await Promise.all(
    arquivos.map((arquivo) => arquivo.arrayBuffer().then((buf) => analisarUm(new Uint8Array(buf)))),
  )

  const analises: AnaliseNota[] = []
  for (let i = 0; i < resultados.length; i++) {
    const r = resultados[i]
    if (r.erro) return { erro: `${arquivos[i].name}: ${r.erro}` }
    if (r.analise) analises.push(r.analise)
  }

  return { analises }
}

async function analisarUm(
  bytes: Uint8Array,
): Promise<{ analise?: AnaliseNota; erro?: string }> {
  const supabase = await criarClienteServidor()

  let extracao
  try {
    extracao = await extrairNota(bytes)
  } catch (e) {
    console.error('analisarUm/extrairNota:', e)
    return { erro: 'Não foi possível ler o arquivo. Lance a mercadoria manualmente.' }
  }

  if (extracao.itens.length === 0) {
    return { erro: 'Nenhum item encontrado nesta nota. Lance a mercadoria manualmente.' }
  }

  const [tiposR, marcasR] = await Promise.all([
    supabase.from('tipos_peca').select('id, nome, aliases'),
    supabase.from('marcas').select('id, nome, cnpj_emitente'),
  ])
  if (tiposR.error || marcasR.error) {
    console.error('analisarUm/catalogo:', tiposR.error?.message ?? marcasR.error?.message)
    return { erro: 'Não foi possível consultar o catálogo de marcas e tipos. Tente de novo.' }
  }

  const tipos = tiposR.data as TipoComAliases[]
  const listaMarcas = marcasR.data

  const porCnpj = extracao.cabecalho.cnpj
    ? listaMarcas.find((m) => m.cnpj_emitente === extracao.cabecalho.cnpj)
    : undefined

  const sugerida = extracao.cabecalho.marcaSugerida
  const porNome = !porCnpj && sugerida
    ? sugerirParecido(sugerida, listaMarcas, (m) => m.nome)
      ?? listaMarcas.find((m) => m.nome.toUpperCase() === sugerida.toUpperCase())
    : undefined

  const marca = porCnpj ?? porNome ?? null

  const origemMarca: OrigemMarca | null = porCnpj
    ? 'cnpj'
    : porNome
      ? 'catalogo'
      : sugerida
        ? (extracao.cabecalho.marcaConfiavel ? 'email' : 'razao-social')
        : null

  // Guarda contra duplicata, por peça: uma importação anterior (parcial ou
  // completa) desta mesma nota já carimbou em movimentos_estoque o carimbo de
  // cada peça que lançou. Reabrir o mesmo arquivo filtra essas fora e sobra só o que ainda não foi.
  let linhas = agruparLinhas(extracao.itens, tipos)
  let jaImportada = false
  let linhasJaLancadas = 0

  if (extracao.cabecalho.chaveAcesso) {
    const { data: movsExistentes, error: erroMovs } = await supabase
      .from('movimentos_estoque')
      .select('nf_linha_chave')
      .eq('nf_chave', extracao.cabecalho.chaveAcesso)
    if (erroMovs) {
      console.error('analisarUm/movimentos:', erroMovs.message)
      return { erro: 'Não foi possível conferir se esta nota já foi importada. Tente de novo.' }
    }

    if (movsExistentes.length > 0) {
      if (movsExistentes.some((m) => !m.nf_linha_chave)) {
        jaImportada = true
      } else {
        const chavesLancadas = new Set(movsExistentes.map((m) => m.nf_linha_chave as string))
        const totalAntes = linhas.length

        linhas = linhas
          .map((l) => {
            const tamanhos = l.tamanhos.filter((t) => !chavesLancadas.has(chaveDaPeca(l.chave, t.tamanho)))
            if (tamanhos.length === l.tamanhos.length) return l
            return { ...l, tamanhos, quantidade: tamanhos.reduce((s, t) => s + t.quantidade, 0) }
          })
          .filter((l) => l.tamanhos.length > 0)

        linhasJaLancadas = totalAntes - linhas.length
      }
    }
  }

  return {
    analise: {
      cabecalho: extracao.cabecalho,
      viaIa: extracao.viaIa,
      jaImportada,
      linhasJaLancadas,
      marcaId: marca?.id ?? null,
      marcaNome: marca?.nome ?? extracao.cabecalho.marcaSugerida ?? null,
      origemMarca,
      linhas,
    },
  }
}

export type LinhaFinal = {
  tipoId: string
  tamanho: string | null
  quantidade: number
  preco: number
  custo: number | null
  origem: string
  modelo: string | null
  codigosBarras: string[]
  codigosIdentificacao: string[]
  chave: string
}

/**
 * Grava a nota conferida no estoque numa transação só (RPC `importar_nota`):
 * ou todas as linhas entram, ou nenhuma entra — e o vínculo do CNPJ com a marca
 * vai na mesma transação. O CNPJ só é gravado na marca se ela ainda não tinha
 * um e se nenhuma outra o usa — é o que faz a próxima nota do mesmo emitente
 * resolver sozinha, sem sobrescrever uma marca já vinculada a outro CNPJ.
 */
export async function importarNota(
  marcaId: string,
  linhas: LinhaFinal[],
  nfChave: string | null,
  cnpjEmitente: string | null,
): Promise<{ erro?: string; total?: number }> {
  if (!marcaId) return { erro: 'Escolha a marca antes de confirmar.' }
  if (linhas.length === 0) return { erro: 'Nenhuma linha para importar.' }
  if (linhas.some((l) => !l.tipoId)) return { erro: 'Há linhas sem tipo de peça definido.' }
  if (linhas.some((l) => l.quantidade <= 0)) return { erro: 'Há linhas com quantidade inválida.' }
  if (linhas.some((l) => l.preco <= 0)) return { erro: 'Há linhas sem preço de venda.' }

  const { erro, dados } = await executarRpcComDados<number>(
    'importarNota',
    'importar_nota',
    {
      p_marca_id: marcaId,
      p_nf_chave: nfChave,
      p_cnpj_emitente: cnpjEmitente,
      p_linhas: linhas.map((l) => ({
        tipo_id: l.tipoId,
        tamanho: l.tamanho,
        quantidade: l.quantidade,
        preco: l.preco,
        custo: l.custo,
        origem: l.origem,
        modelo: l.modelo,
        codigos_barras: l.codigosBarras,
        codigos_identificacao: l.codigosIdentificacao,
        chave: l.chave,
      })),
    },
    {
      erro: 'Não foi possível importar a nota.',
      traducoes: [['ja importada', 'Esta nota já foi importada antes.']],
      revalidar: TELAS_ESTOQUE,
    },
  )

  if (erro) return { erro }
  return { total: dados }
}

/**
 * Ensina um termo novo ao dicionário de um tipo de peça. Chamada uma vez por
 * termo inédito, na confirmação do usuário — a leitura da nota sugere, mas
 * quem decide é sempre uma pessoa, porque uma fusão errada não tem volta.
 */
export async function aprenderAlias(tipoId: string, alias: string): Promise<{ erro?: string }> {
  const termo = normalizar(alias)
  if (!termo) return { erro: 'Termo vazio.' }

  const supabase = await criarClienteServidor()

  const falhou = (causa: string) => {
    console.error('aprenderAlias:', causa)
    return { erro: 'Não foi possível salvar o apelido.' }
  }

  const { data: tipo, error: erroTipo } = await supabase
    .from('tipos_peca').select('aliases').eq('id', tipoId).maybeSingle()
  if (erroTipo) return falhou(erroTipo.message)
  if (!tipo) return { erro: 'Tipo de peça não encontrado.' }
  if (tipo.aliases.includes(termo)) return {}

  const { error } = await supabase
    .from('tipos_peca').update({ aliases: [...tipo.aliases, termo] }).eq('id', tipoId)
  if (error) return falhou(error.message)
  return {}
}
