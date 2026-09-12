'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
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
  // Linhas desta nota que a tela nao mostra mais porque uma visita anterior
  // (importacao parcial) ja lancou exatamente essas -- reenviar o mesmo
  // arquivo so oferece o que ainda falta.
  linhasJaLancadas: number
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
 * Uma compra costuma chegar como duas ou três notas, então o upload aceita
 * vários arquivos e devolve uma análise por arquivo. Elas são conferidas e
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

  // Cada arquivo e independente (le, nao escreve nada), entao roda em paralelo:
  // com varios caindo no fallback de IA, processar em serie multiplicava a
  // espera pelo numero de arquivos com o caixa travado em "Lendo…".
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

  const [{ data: tiposBrutos }, { data: marcas }] = await Promise.all([
    supabase.from('tipos_peca').select('id, nome, aliases'),
    supabase.from('marcas').select('id, nome, cnpj_emitente'),
  ])

  const tipos = (tiposBrutos ?? []) as TipoComAliases[]
  const listaMarcas = marcas ?? []

  // Resolução da marca, do sinal mais barato para o mais caro: um CNPJ já visto
  // resolve em silêncio; senão, a dica do domínio do e-mail é comparada com as
  // marcas conhecidas.
  const porCnpj = extracao.cabecalho.cnpj
    ? listaMarcas.find((m) => m.cnpj_emitente === extracao.cabecalho.cnpj)
    : undefined

  const sugerida = extracao.cabecalho.marcaSugerida
  const porNome = !porCnpj && sugerida
    // sugerirParecido devolve null em acerto exato — não há o que corrigir —,
    // então a busca por nome idêntico vem logo atrás.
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
  // cada peça que lançou -- e a peça é o par linha+tamanho, não a linha, já que
  // uma linha da conferência vira uma peça de estoque por tamanho. Reabrir o
  // mesmo arquivo filtra essas fora e sobra só o que ainda não foi.
  let linhas = agruparLinhas(extracao.itens, tipos)
  let jaImportada = false
  let linhasJaLancadas = 0

  if (extracao.cabecalho.chaveAcesso) {
    const { data: movsExistentes } = await supabase
      .from('movimentos_estoque')
      .select('nf_linha_chave')
      .eq('nf_chave', extracao.cabecalho.chaveAcesso)

    if (movsExistentes && movsExistentes.length > 0) {
      // Nota tocada por uma importação de antes deste carimbo por linha
      // existir: não há como saber com segurança quais linhas exatamente já
      // entraram, então o bloqueio continua sendo da nota inteira.
      if (movsExistentes.some((m) => !m.nf_linha_chave)) {
        jaImportada = true
      } else {
        const chavesLancadas = new Set(movsExistentes.map((m) => m.nf_linha_chave as string))
        const totalAntes = linhas.length

        // Uma linha pode ter só parte dos tamanhos lançada (o usuário lançou as
        // peças acima de R$70 e deixou o resto). Aí ela volta com os tamanhos
        // que faltam, e não some inteira nem reaparece inteira.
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
  // Chave de agrupamento da linha (ver agrupar.ts), gravada em
  // movimentos_estoque.nf_linha_chave -- é o que permite lançar só parte da
  // nota agora e completar o resto depois, sem duplicar o que já entrou.
  chave: string
}

/**
 * Grava a nota conferida no estoque numa transação só (RPC `importar_nota`):
 * ou todas as linhas entram, ou nenhuma entra. O CNPJ só é gravado na marca se
 * ela ainda não tinha um — é o que faz a próxima nota do mesmo emitente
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

  const supabase = await criarClienteServidor()

  const { data, error } = await supabase.rpc('importar_nota', {
    p_marca_id: marcaId,
    p_nf_chave: nfChave,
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
  })

  if (error) {
    console.error('importarNota:', error.message)
    return {
      erro: error.message.includes('ja importada')
        ? 'Esta nota já foi importada antes.'
        : 'Não foi possível importar a nota.',
    }
  }

  if (cnpjEmitente) {
    await supabase.from('marcas').update({ cnpj_emitente: cnpjEmitente }).eq('id', marcaId).is('cnpj_emitente', null)
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return { total: data as number }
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

  const { data: tipo } = await supabase.from('tipos_peca').select('aliases').eq('id', tipoId).single()
  if (!tipo) return { erro: 'Tipo de peça não encontrado.' }
  if (tipo.aliases.includes(termo)) return {}

  const { error } = await supabase
    .from('tipos_peca').update({ aliases: [...tipo.aliases, termo] }).eq('id', tipoId)

  return error ? { erro: 'Não foi possível salvar o apelido.' } : {}
}
