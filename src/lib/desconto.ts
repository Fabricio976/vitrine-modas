// Os dois campos de desconto da tela do carrinho sao espelho um do outro:
// preencheu reais, a porcentagem aparece; preencheu porcentagem, os reais
// aparecem. Ambos saem arredondados ao centavo / centesimo para o valor
// exibido ser exatamente o valor gravado.

import { emCentavos } from '@/lib/pagamentos'

// `semTeto` existe pro acrescimo de juros do cartao: desconto nunca passa de
// 100% do subtotal, mas juros de parcelamento podem passar (ex.: 119,98 vira
// 205, mais de 70% de acrescimo).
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
  const porUnidade = unidades.map(() => 0)
  const subtotalCentavos = unidades.reduce((acc, u) => acc + u.precoCentavos, 0)
  if (subtotalCentavos <= 0 || valorCentavos <= 0) return porUnidade

  const restos = unidades.map((u, i) => {
    const bruto = (valorCentavos * u.precoCentavos) / subtotalCentavos
    porUnidade[i] = Math.floor(bruto)
    return bruto - porUnidade[i]
  })

  let faltam = valorCentavos - porUnidade.reduce((acc, c) => acc + c, 0)
  const ordemPorMaiorResto = restos.map((_, i) => i).sort((a, b) => restos[b] - restos[a])
  for (let k = 0; k < ordemPorMaiorResto.length && faltam > 0; k++, faltam--) {
    porUnidade[ordemPorMaiorResto[k]] += 1
  }
  return porUnidade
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
  const unidades = expandirUnidades(itens)
  const subtotalCentavos = unidades.reduce((acc, u) => acc + u.precoCentavos, 0)
  const descontoCentavos = subtotalCentavos <= 0 ? 0 : Math.min(subtotalCentavos, Math.max(0, emCentavos(descontoReais)))
  const descontoPorUnidade = ratearPorUnidade(unidades, descontoCentavos)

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

// Os juros do parcelamento no cartao sao repassados pro preco: a maquina
// mostra um valor final maior, e e esse valor final que precisa fechar com o
// pagamento (o RPC recalcula o total a partir do preco_unitario de cada
// linha). Por isso o acrescimo vira preco, nao um campo separado — ao
// contrario do desconto, nao existe "acrescimo_unitario" na venda_itens.
export function distribuirAcrescimo(itens: ItemParaDesconto[], acrescimoReais: number): ItemComDesconto[] {
  const unidades = expandirUnidades(itens)
  const acrescimoCentavos = Math.max(0, emCentavos(acrescimoReais))
  const acrescimoPorUnidade = ratearPorUnidade(unidades, acrescimoCentavos)

  const grupos = new Map<string, { itemId: string; precoCentavos: number; quantidade: number }>()
  unidades.forEach((u, i) => {
    const precoCentavos = u.precoCentavos + acrescimoPorUnidade[i]
    const chave = `${u.itemId}|${precoCentavos}`
    const grupo = grupos.get(chave)
    if (grupo) grupo.quantidade += 1
    else grupos.set(chave, { itemId: u.itemId, precoCentavos, quantidade: 1 })
  })

  return [...grupos.values()].map((g) => ({
    itemId: g.itemId,
    quantidade: g.quantidade,
    precoUnitario: g.precoCentavos / 100,
    descontoUnitario: 0,
  }))
}
