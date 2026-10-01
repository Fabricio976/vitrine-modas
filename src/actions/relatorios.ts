'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import { inicioDoMesNaLoja, inicioDoDiaNaLoja, dataNaLoja, horaNaLoja, limitesDoMesNaLoja } from '@/lib/data'
import { descreverItemVendido, type ItemVendidoBruto } from '@/lib/venda/item-vendido'

export type ResumoMes = {
  mes: string
  receitaBruta: number
  desconto: number
  receitaLiquida: number
  custoConhecido: number
  lucroApurado: number
  pecas: number
  pecasSemCusto: number
  /** Vendidas com custo deduzido do preço de etiqueta, não vindo de nota. */
  pecasCustoEstimado: number
}

export type ReceitaMarca = { marcaId: string; marca: string; receita: number; pecas: number }

export type MarcaMaisVendida = { marca: string; vendidas: number; receita: number }

export type ItemParado = {
  marca: string; tipo: string; tamanho: string | null
  preco: number; saldo: number; diasSemVenda: number | null
}

export async function resumoDoMes(mesIso?: string): Promise<ResumoMes | null> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_vendas_mes').select('*').eq('mes', mesIso ?? inicioDoMesNaLoja()).maybeSingle()

  if (error) {
    console.error('resumoDoMes:', error.message)
    throw new Error('Não foi possível carregar o resumo do mês.')
  }
  if (!data) return null

  return {
    mes: data.mes,
    receitaBruta: Number(data.receita_bruta ?? 0),
    desconto: Number(data.desconto ?? 0),
    receitaLiquida: Number(data.receita_liquida ?? 0),
    custoConhecido: Number(data.custo_conhecido ?? 0),
    lucroApurado: Number(data.lucro_apurado ?? 0),
    pecas: Number(data.pecas ?? 0),
    pecasSemCusto: Number(data.pecas_sem_custo ?? 0),
    pecasCustoEstimado: Number(data.pecas_custo_estimado ?? 0),
  }
}

export async function receitaPorMarca(mesIso?: string): Promise<ReceitaMarca[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_receita_marca').select('marca_id, marca, receita, pecas')
    .eq('mes', mesIso ?? inicioDoMesNaLoja())
    .order('receita', { ascending: false })

  if (error) {
    console.error('receitaPorMarca:', error.message)
    throw new Error('Não foi possível carregar a receita por marca.')
  }

  return (data ?? []).map((r) => ({
    marcaId: r.marca_id,
    marca: r.marca,
    receita: Number(r.receita ?? 0),
    pecas: Number(r.pecas ?? 0),
  }))
}

export type PecaVendida = { id: string; dia: string; hora: string; descricao: string; valor: number }

type PecaVendidaBruta = ItemVendidoBruto & {
  id: string
  preco_unitario: number
  desconto_unitario: number
  vendas: { criado_em: string }
}

/**
 * As peças que saíram da loja no mês, as mesmas que `vw_receita_marca` conta em
 * `pecas`: venda concluída feita no mês. O valor de cada uma é o que ela custou
 * na venda, não a receita do mês — fiado só vira receita quando é pago.
 */
export async function pecasVendidasDaMarca(mesIso: string, marcaId: string): Promise<PecaVendida[]> {
  const supabase = await criarClienteServidor()
  const { inicio, fim } = limitesDoMesNaLoja(mesIso)

  // O filtro sobre tabela embutida só descarta a linha de venda_itens com
  // `!inner`; sem ele o PostgREST devolve todos os itens, só com o embed nulo.
  const { data, error } = await supabase
    .from('venda_itens')
    .select(`
      id, quantidade, preco_unitario, desconto_unitario,
      vendas!inner(criado_em),
      itens_estoque!inner(tamanho, marcas(nome), tipos_peca(nome))
    `)
    .eq('vendas.status', 'concluida')
    .gte('vendas.criado_em', inicio)
    .lt('vendas.criado_em', fim)
    .eq('itens_estoque.marca_id', marcaId)

  if (error) {
    console.error('pecasVendidasDaMarca:', error.message)
    throw new Error('Não foi possível carregar as peças vendidas da marca.')
  }

  return ((data ?? []) as unknown as PecaVendidaBruta[])
    .sort((a, b) => b.vendas.criado_em.localeCompare(a.vendas.criado_em))
    .map((p) => ({
      id: p.id,
      dia: dataNaLoja(new Date(p.vendas.criado_em)),
      hora: horaNaLoja(p.vendas.criado_em),
      descricao: descreverItemVendido(p),
      valor: (Number(p.preco_unitario) - Number(p.desconto_unitario)) * p.quantidade,
    }))
}

// Marcas por quantidade vendida nos últimos 90 dias (mesma janela de vw_mais_vendidos), não por item
export async function maisVendidos(limite = 10): Promise<MarcaMaisVendida[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from('vw_mais_vendidos').select('marca, vendidas, receita')
  if (error) {
    console.error('maisVendidos:', error.message)
    throw new Error('Não foi possível carregar os mais vendidos.')
  }

  const porMarca = new Map<string, MarcaMaisVendida>()
  for (const r of data ?? []) {
    const atual = porMarca.get(r.marca) ?? { marca: r.marca, vendidas: 0, receita: 0 }
    atual.vendidas += Number(r.vendidas)
    atual.receita += Number(r.receita ?? 0)
    porMarca.set(r.marca, atual)
  }

  return [...porMarca.values()]
    .sort((a, b) => b.vendidas - a.vendidas)
    .slice(0, limite)
}

export async function estoqueParado(diasMinimos = 60, diasMinimosCadastro = 30): Promise<ItemParado[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from('vw_estoque_parado').select('*')
  if (error) {
    console.error('estoqueParado:', error.message)
    throw new Error('Não foi possível carregar o estoque parado.')
  }

  // Peça que nunca vendeu também está parada — mas só depois de já ter tido
  // tempo de vender. dias_sem_venda é null tanto pra "acabou de chegar" quanto
  // pra "ninguém quis"; sem olhar dias_desde_cadastro, os dois casos eram
  // indistinguíveis e toda peça nova entrava direto na lista de parado.
  // Peça que já vendeu e parou segue pela regra de sempre (dias_sem_venda).
  // Linha zerada fica de fora aqui — nada está encalhado se nada sobrou.
  return (data ?? [])
    .filter((r) => Number(r.saldo) > 0)
    .filter((r) => r.dias_sem_venda === null
      ? Number(r.dias_desde_cadastro) >= diasMinimosCadastro
      : Number(r.dias_sem_venda) >= diasMinimos)
    .map((r) => ({
      marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
      preco: Number(r.preco_venda), saldo: Number(r.saldo),
      diasSemVenda: r.dias_sem_venda === null ? null : Number(r.dias_sem_venda),
    }))
    .sort((a, b) => (b.diasSemVenda ?? Infinity) - (a.diasSemVenda ?? Infinity))
}

export type VendaPorDia = { dia: string; total: number }

// Total vendido por dia, últimos N dias corridos (hoje incluso) 
export async function vendasPorDia(dias = 14): Promise<VendaPorDia[]> {
  const supabase = await criarClienteServidor()
  const desde = inicioDoDiaNaLoja(new Date(Date.now() - (dias - 1) * 86_400_000))

  const { data, error } = await supabase
    .from('vendas')
    .select('criado_em, total_liquido')
    .eq('status', 'concluida')
    .gte('criado_em', desde)

  if (error) {
    console.error('vendasPorDia:', error.message)
    throw new Error('Não foi possível carregar as vendas por dia.')
  }

  const porDia = new Map<string, number>()
  for (const v of (data ?? [])) {
    const dia = dataNaLoja(new Date(v.criado_em as string))
    porDia.set(dia, (porDia.get(dia) ?? 0) + Number(v.total_liquido))
  }

  const resultado: VendaPorDia[] = []
  for (let i = dias - 1; i >= 0; i--) {
    const dia = dataNaLoja(new Date(Date.now() - i * 86_400_000))
    resultado.push({ dia, total: porDia.get(dia) ?? 0 })
  }
  return resultado
}
