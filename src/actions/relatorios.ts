'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import { inicioDoMesNaLoja, inicioDoDiaNaLoja, dataNaLoja } from '@/lib/data'

export type ResumoMes = {
  mes: string
  receitaBruta: number
  desconto: number
  receitaLiquida: number
  custoConhecido: number
  lucroApurado: number
  pecas: number
  pecasSemCusto: number
}

export type ReceitaMarca = { marca: string; receita: number; pecas: number }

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
  }
}

export async function receitaPorMarca(mesIso?: string): Promise<ReceitaMarca[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_receita_marca').select('marca, receita, pecas')
    .eq('mes', mesIso ?? inicioDoMesNaLoja())
    .order('receita', { ascending: false })

  if (error) {
    console.error('receitaPorMarca:', error.message)
    throw new Error('Não foi possível carregar a receita por marca.')
  }

  return (data ?? []).map((r) => ({
    marca: r.marca,
    receita: Number(r.receita ?? 0),
    pecas: Number(r.pecas ?? 0),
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

export async function estoqueParado(diasMinimos = 60): Promise<ItemParado[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase.from('vw_estoque_parado').select('*')
  if (error) {
    console.error('estoqueParado:', error.message)
    throw new Error('Não foi possível carregar o estoque parado.')
  }

  // Peça que nunca vendeu também está parada, e é o caso mais interessante:
  // significa que a loja comprou algo que ninguém quis, não que um bom vendedor
  // esfriou. `dias_sem_venda` é null nesses, então o filtro precisa deixar passar.
  // Linha zerada fica de fora aqui — nada está encalhado se nada sobrou.
  return (data ?? [])
    .filter((r) => Number(r.saldo) > 0)
    .filter((r) => r.dias_sem_venda === null || Number(r.dias_sem_venda) >= diasMinimos)
    .map((r) => ({
      marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
      preco: Number(r.preco_venda), saldo: Number(r.saldo),
      diasSemVenda: r.dias_sem_venda === null ? null : Number(r.dias_sem_venda),
    }))
    .sort((a, b) => (b.diasSemVenda ?? Infinity) - (a.diasSemVenda ?? Infinity))
}

export async function estoqueBaixo(): Promise<ItemParado[]> {
  const supabase = await criarClienteServidor()

  const [{ data: config, error: erroConfig }, { data, error: erroParado }] = await Promise.all([
    supabase.from('configuracoes').select('estoque_minimo').single(),
    supabase.from('vw_estoque_parado').select('*'),
  ])

  if (erroConfig) {
    console.error('estoqueBaixo/config:', erroConfig.message)
    throw new Error('Não foi possível carregar o estoque baixo.')
  }
  if (erroParado) {
    console.error('estoqueBaixo/parado:', erroParado.message)
    throw new Error('Não foi possível carregar o estoque baixo.')
  }
  if (!config) {
    console.error('estoqueBaixo/config: single() sem erro devolveu data nulo')
    throw new Error('Não foi possível carregar o estoque baixo.')
  }

  const minimo = Number(config.estoque_minimo)

  // Sem filtro de saldo > 0: o que esgotou é justamente o mais urgente de repor.
  return (data ?? [])
    .filter((r) => Number(r.saldo) <= minimo)
    .map((r) => ({
      marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
      preco: Number(r.preco_venda), saldo: Number(r.saldo),
      diasSemVenda: r.dias_sem_venda === null ? null : Number(r.dias_sem_venda),
    }))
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
