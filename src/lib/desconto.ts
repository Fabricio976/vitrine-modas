// Os dois campos de desconto da tela do carrinho sao espelho um do outro:
// preencheu reais, a porcentagem aparece; preencheu porcentagem, os reais
// aparecem. Ambos saem arredondados ao centavo / centesimo para o valor
// exibido ser exatamente o valor gravado.

import { emCentavos } from '@/lib/pagamentos'

export function reaisDePercentual(subtotal: number, percentual: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || percentual <= 0) return 0
  const centavos = Math.min(base, Math.round((base * percentual) / 100))
  return centavos / 100
}

export function percentualDeReais(subtotal: number, reais: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || reais <= 0) return 0
  const desconto = Math.min(base, emCentavos(reais))
  return Math.round((desconto / base) * 10000) / 100
}

export type ItemParaDesconto = { itemId: string; preco: number; quantidade: number }
export type ItemComDesconto = {
  itemId: string
  quantidade: number
  precoUnitario: number
  descontoUnitario: number
}

// O desconto do carrinho e um valor unico, mas a RPC registra um
// `desconto_unitario` por linha de venda_itens (que ela multiplica pela
// quantidade da linha). Rateio ingenuo (desconto / total de pecas) nao fecha:
// o resto da divisao pode fazer a soma nao bater com o desconto pedido, e uma
// peca barata pode acabar com desconto maior que o proprio preco.
//
// A solucao e ratear centavo a centavo por PECA (nao por linha): cada peca
// individual recebe uma fatia proporcional ao seu proprio preco, com o
// metodo do maior resto para os centavos que sobram da divisao. Isso garante
// fechamento exato e nunca deixa uma peca com desconto acima do seu preco.
// Pecas do mesmo item que acabam com o mesmo desconto voltam a se agrupar
// numa unica linha.
export function distribuirDesconto(itens: ItemParaDesconto[], descontoReais: number): ItemComDesconto[] {
  const unidades: { itemId: string; precoCentavos: number }[] = []
  for (const item of itens) {
    for (let i = 0; i < item.quantidade; i++) {
      unidades.push({ itemId: item.itemId, precoCentavos: emCentavos(item.preco) })
    }
  }

  const subtotalCentavos = unidades.reduce((acc, u) => acc + u.precoCentavos, 0)
  const descontoCentavos = subtotalCentavos <= 0 ? 0 : Math.min(subtotalCentavos, Math.max(0, emCentavos(descontoReais)))

  const descontoPorUnidade = unidades.map(() => 0)
  if (descontoCentavos > 0) {
    const restos = unidades.map((u, i) => {
      const bruto = (descontoCentavos * u.precoCentavos) / subtotalCentavos
      descontoPorUnidade[i] = Math.floor(bruto)
      return bruto - descontoPorUnidade[i]
    })

    let faltam = descontoCentavos - descontoPorUnidade.reduce((acc, c) => acc + c, 0)
    const ordemPorMaiorResto = restos.map((_, i) => i).sort((a, b) => restos[b] - restos[a])
    for (let k = 0; k < ordemPorMaiorResto.length && faltam > 0; k++, faltam--) {
      descontoPorUnidade[ordemPorMaiorResto[k]] += 1
    }
  }

  const grupos = new Map<string, { itemId: string; precoCentavos: number; descontoCentavos: number; quantidade: number }>()
  unidades.forEach((u, i) => {
    const chave = `${u.itemId}|${descontoPorUnidade[i]}`
    const grupo = grupos.get(chave)
    if (grupo) grupo.quantidade += 1
    else grupos.set(chave, { itemId: u.itemId, precoCentavos: u.precoCentavos, descontoCentavos: descontoPorUnidade[i], quantidade: 1 })
  })

  return [...grupos.values()].map((g) => ({
    itemId: g.itemId,
    quantidade: g.quantidade,
    precoUnitario: g.precoCentavos / 100,
    descontoUnitario: g.descontoCentavos / 100,
  }))
}
