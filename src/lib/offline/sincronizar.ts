import { invalidarVendas, invalidarFiado } from '@/lib/cache/invalidar'
// A venda passa a ser gravada pelo NAVEGADOR, nao por Server Action. Server
// Action e um POST ao servidor: offline ela so falha. A RPC ja e
// `security invoker` com grant para `authenticated`, entao o navegador chama
// direto com o token do funcionario e a RLS continua valendo — nenhuma
// permissao nova foi aberta no banco.

import { criarClienteBrowser } from '@/lib/supabase/client'
import { gerarId } from '@/lib/id'
import { validarRateio, type Pagamento } from '@/lib/pagamentos'
import {
  salvarCatalogo, baixarSaldoLocal, enfileirar, lerFila, contarFila,
  atualizarNaFila, removerDaFila, lerCatalogo,
  salvarCodigos, lerCodigo, guardarCodigo, removerCodigoLocal,
  enfileirarVinculo, lerFilaVinculos, removerVinculoDaFila,
  type LinhaCatalogo, type ClienteLocal,
} from '@/lib/offline/deposito'
import {
  classificarErro, ordenarParaEnvio, deveDesistir,
  type ItemFila, type VendaNaFila,
} from '@/lib/offline/fila'
import { desfechoDoVinculo, type ResultadoVinculo } from '@/lib/offline/vinculos'

/**
 * Refaz o retrato local. Chamar ao abrir o app e depois de cada sincronizacao.
 *
 * Com venda pendente na fila, o saldo local ja foi baixado por
 * `baixarSaldoLocal` mas o servidor ainda nao sabe disso — buscar o retrato
 * agora sobrescreveria esse saldo com o valor antigo (ainda cheio) e a mesma
 * ultima peca ficaria vendavel de novo antes da venda pendente sincronizar.
 * So faz sentido buscar retrato novo quando a fila esta vazia.
 */
export async function atualizarRetrato(): Promise<void> {
  if ((await contarFila()) > 0) return

  const supabase = criarClienteBrowser()

  const [estoque, clientes, codigos] = await Promise.all([
    supabase
      .from('itens_estoque')
      .select('id, tamanho, preco_venda, saldo, modelo, marcas(nome), tipos_peca(nome)')
      .eq('ativo', true),
    supabase.from('vw_saldo_cliente').select('id, nome, telefone, saldo'),
    supabase.from('codigos_barras').select('codigo, item_id'),
  ])

  if (estoque.error || clientes.error || codigos.error) {
    // Sem internet nao e erro: o retrato antigo continua servindo.
    console.warn('atualizarRetrato:', estoque.error?.message ?? clientes.error?.message ?? codigos.error?.message)
    return
  }

  type ItemBruto = {
    id: string; tamanho: string | null; preco_venda: number; saldo: number
    modelo: string | null
    marcas: { nome: string }; tipos_peca: { nome: string }
  }

  const linhas: LinhaCatalogo[] = ((estoque.data ?? []) as unknown as ItemBruto[]).map((i) => ({
    id: i.id,
    marca: i.marcas.nome,
    tipo: i.tipos_peca.nome,
    modelo: i.modelo,
    tamanho: i.tamanho,
    preco: Number(i.preco_venda),
    saldo: Number(i.saldo),
  }))

  const pessoas: ClienteLocal[] = (clientes.data ?? []).map((c) => ({
    id: c.id as string,
    nome: c.nome as string,
    telefone: (c.telefone as string | null) ?? null,
    saldo: Number(c.saldo),
  }))

  await salvarCatalogo(linhas, pessoas)
  await salvarCodigos(
    (codigos.data ?? []).map((c) => ({ codigo: c.codigo as string, itemId: c.item_id as string })),
  )
}

/**
 * Acha a peca de um codigo bipado no retrato local.
 *
 * Local e nao rede de proposito: bipar tem que funcionar com o wi-fi caido, e
 * o retrato ja e a fonte que a tela de venda usa para tudo o mais.
 */
export async function resolverCodigo(codigo: string): Promise<LinhaCatalogo | null> {
  const vinculo = await lerCodigo(codigo)
  if (!vinculo) return null

  const catalogo = await lerCatalogo()
  return catalogo.find((l) => l.id === vinculo.itemId) ?? null
}

/**
 * Registra que este codigo e esta peca. Guarda local na hora — a proxima
 * bipada ja acha, mesmo offline — e enfileira o envio.
 */
export async function aprenderVinculo(codigo: string, itemId: string): Promise<void> {
  await guardarCodigo({ codigo, itemId })
  await enfileirarVinculo({ id: gerarId(), codigo, itemId, criadoEm: new Date().toISOString() })
  await sincronizarVinculos()
}

/** Sobe os vínculos pendentes. Devolve quantos ficaram divergentes. */
export async function sincronizarVinculos(): Promise<number> {
  const supabase = criarClienteBrowser()
  let divergentes = 0

  for (const v of await lerFilaVinculos()) {
    const { data, error } = await supabase.rpc('vincular_codigo', {
      p_codigo: v.codigo, p_item_id: v.itemId,
    })

    const desfecho = desfechoDoVinculo(
      error ? null : (data as ResultadoVinculo),
      v.itemId,
    )

    if (desfecho.acao === 'manter') continue

    if (desfecho.aviso === 'divergente') {
      divergentes++
      // O vinculo da nota venceu e apontava para OUTRA peca: alguem bipou
      // errado. Sumir com isso em silencio esconderia o engano.
      console.warn(`vínculo divergente descartado: ${v.codigo}`)

      // O espelho local tambem esta errado — ainda aponta para a peca que a
      // pessoa escolheu. Trazer o valor oficial; nao conseguindo, apagar. Um
      // vinculo local sabidamente errado e pior que nenhum: a proxima bipada
      // mostraria a peca errada com cara de certeza, e o retrato seguinte
      // repoe o valor certo de qualquer forma.
      const { data: oficial } = await supabase
        .from('codigos_barras').select('item_id').eq('codigo', v.codigo).maybeSingle()

      if (oficial) await guardarCodigo({ codigo: v.codigo, itemId: oficial.item_id as string })
      else await removerCodigoLocal(v.codigo)
    }

    await removerVinculoDaFila(v.id)
  }

  return divergentes
}

async function enviar(venda: VendaNaFila): Promise<'ok' | 'repetir' | 'conflito'> {
  const supabase = criarClienteBrowser()

  const { error } = await supabase.rpc('registrar_venda', {
    p_itens: venda.itens.map((i) => ({
      item_id: i.itemId,
      quantidade: i.quantidade,
      preco_unitario: i.precoUnitario,
      desconto_unitario: i.descontoUnitario,
    })),
    p_pagamentos: venda.pagamentos.map((p) => ({
      forma: p.forma, valor: p.valor, cliente_id: p.clienteId ?? null,
    })),
    p_venda_id: venda.id,
    p_criado_em: venda.criadoEm,
    p_origem: 'offline',
  })

  if (!error) return 'ok'

  const desfecho = classificarErro(error.code, error.message)
  // 'ja_existe' significa que a primeira tentativa chegou e a resposta se
  // perdeu. Do ponto de vista da loja, a venda esta gravada: e sucesso.
  if (desfecho === 'ja_existe') return 'ok'
  return desfecho
}

/**
 * Tenta subir tudo que esta na fila, da venda mais antiga para a mais nova.
 * Devolve quantas continuam pendentes.
 */
export async function sincronizarFila(): Promise<number> {
  const fila = ordenarParaEnvio(await lerFila())
  let pendentes = 0

  for (const venda of fila) {
    if (deveDesistir(venda)) { pendentes++; continue }

    const resultado = await enviar(venda)

    if (resultado === 'ok') {
      invalidarVendas()
      if (venda.pagamentos.some(p => p.forma === 'fiado')) invalidarFiado()
      await removerDaFila(venda.id)
      continue
    }

    // Nem 'repetir' nem 'conflito' apagam a venda. A peca saiu da loja; o
    // registro so sai da fila quando o banco confirmar que recebeu.
    await atualizarNaFila({
      ...venda,
      tentativas: venda.tentativas + 1,
      ultimoErro: resultado === 'conflito' ? 'conflito' : 'sem conexão',
    })
    pendentes++

    // Ordem importa: se a mais antiga nao subiu, parar aqui evita baixar o
    // estoque de uma venda posterior antes da anterior.
    if (resultado === 'repetir') break
  }

  return pendentes
}

/**
 * Registra a venda. Tenta o banco primeiro; se a rede falhar, guarda na fila e
 * devolve `enviada: false` — a tela mostra o contador de pendentes.
 */
export async function venderAgora(
  itens: ItemFila[],
  pagamentos: Pagamento[],
): Promise<{ id: string; enviada: boolean; erro?: string }> {
  const totalLiquido = itens.reduce(
    (acc, i) => acc + (i.precoUnitario - i.descontoUnitario) * i.quantidade, 0,
  )
  const rateio = validarRateio(totalLiquido, pagamentos)
  if (!rateio.ok) return { id: '', enviada: false, erro: rateio.erro }

  const venda: VendaNaFila = {
    id: gerarId(),
    criadoEm: new Date().toISOString(),
    itens,
    pagamentos,
    tentativas: 0,
    ultimoErro: null,
  }

  // Baixa o retrato local ANTES de tentar a rede: se a proxima venda for da
  // mesma peca, o saldo na tela ja tem que estar certo, online ou offline.
  for (const i of itens) await baixarSaldoLocal(i.itemId, i.quantidade)

  // A fila recebe a venda primeiro. Se o navegador morrer no meio do envio, a
  // venda sobrevive; a alternativa perderia a venda exatamente no pior momento.
  await enfileirar(venda)

  const resultado = await enviar(venda)
  if (resultado === 'ok') {
    invalidarVendas()
    if (pagamentos.some(p => p.forma === 'fiado')) invalidarFiado()
    await removerDaFila(venda.id)
    return { id: venda.id, enviada: true }
  }

  await atualizarNaFila({ ...venda, tentativas: 1, ultimoErro: resultado })
  return { id: venda.id, enviada: false }
}
