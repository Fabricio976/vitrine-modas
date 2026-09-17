import { emCentavos } from '@/lib/venda/pagamentos'

export function reaisDePercentual(subtotal: number, percentual: number, semTeto = false): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || percentual <= 0) return 0
  const centavos = Math.round((base * percentual) / 100)
  return (semTeto ? centavos : Math.min(base, centavos)) / 100
}

export function percentualDeReais(subtotal: number, reais: number, semTeto = false): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || reais <= 0) return 0
  const valor = emCentavos(reais)
  const usado = semTeto ? valor : Math.min(base, valor)
  return Math.round((usado / base) * 10000) / 100
}

export type ItemParaDesconto = { itemId: string; preco: number; quantidade: number }
export type ItemComDesconto = {
  itemId: string
  quantidade: number
  precoUnitario: number
  descontoUnitario: number
}

function expandirUnidades(itens: ItemParaDesconto[]): { itemId: string; precoCentavos: number }[] {
  const unidades: { itemId: string; precoCentavos: number }[] = []
  for (const item of itens) {
    for (let i = 0; i < item.quantidade; i++) {
      unidades.push({ itemId: item.itemId, precoCentavos: emCentavos(item.preco) })
    }
  }
  return unidades
}

// Rateia `valorCentavos` entre as unidades, proporcional ao preco de cada
// uma, pelo metodo do maior resto — usado tanto pro desconto (some ao preco
// negativo) quanto pro acrescimo de juros do cartao (soma positiva).
function ratearPorUnidade(unidades: { precoCentavos: number }[], valorCentavos: number): number[] {
  const porUnidade = new Array<number>(unidades.length).fill(0)
  const subtotalCentavos = somarPrecos(unidades)
  if (subtotalCentavos <= 0 || valorCentavos <= 0) return porUnidade

  const restos = unidades.map((u, i) => {
    const bruto = (valorCentavos * u.precoCentavos) / subtotalCentavos
    porUnidade[i] = Math.floor(bruto)
    return bruto - porUnidade[i]
  })

  let faltam = valorCentavos - porUnidade.reduce((acc, c) => acc + c, 0)
  const ordemPorMaiorResto = [...restos.keys()].sort((a, b) => restos[b] - restos[a])
  for (let k = 0; k < ordemPorMaiorResto.length && faltam > 0; k++, faltam--) {
    porUnidade[ordemPorMaiorResto[k]] += 1
  }
  return porUnidade
}

function somarPrecos(unidades: { precoCentavos: number }[]): number {
  return unidades.reduce((acc, u) => acc + u.precoCentavos, 0)
}

function distribuir(
  itens: ItemParaDesconto[],
  quanto: (subtotalCentavos: number) => number,
  aplicar: (precoCentavos: number, fatia: number) => { precoCentavos: number; descontoCentavos: number },
): ItemComDesconto[] {
  const unidades = expandirUnidades(itens)
  const fatias = ratearPorUnidade(unidades, quanto(somarPrecos(unidades)))

  const grupos = new Map<string, ItemComDesconto>()
  unidades.forEach((u, i) => {
    const { precoCentavos, descontoCentavos } = aplicar(u.precoCentavos, fatias[i])
    const chave = `${u.itemId}|${precoCentavos}|${descontoCentavos}`
    const grupo = grupos.get(chave)

    if (grupo) {
      grupo.quantidade += 1
      return
    }

    grupos.set(chave, {
      itemId: u.itemId,
      quantidade: 1,
      precoUnitario: precoCentavos / 100,
      descontoUnitario: descontoCentavos / 100,
    })
  })

  return [...grupos.values()]
}

export function distribuirDesconto(itens: ItemParaDesconto[], descontoReais: number): ItemComDesconto[] {
  return distribuir(
    itens,
    (subtotal) => (subtotal <= 0 ? 0 : Math.min(subtotal, Math.max(0, emCentavos(descontoReais)))),
    (precoCentavos, fatia) => ({ precoCentavos, descontoCentavos: fatia }),
  )
}

export function distribuirAcrescimo(itens: ItemParaDesconto[], acrescimoReais: number): ItemComDesconto[] {
  return distribuir(
    itens,
    () => Math.max(0, emCentavos(acrescimoReais)),
    (precoCentavos, fatia) => ({ precoCentavos: precoCentavos + fatia, descontoCentavos: 0 }),
  )
}
