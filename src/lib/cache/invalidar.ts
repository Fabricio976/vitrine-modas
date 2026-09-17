import { mutate } from 'swr'

function invalidar(...prefixos: string[]) {
  return mutate((chave) => typeof chave === 'string' && prefixos.some((p) => chave.startsWith(p)))
}

export function invalidarCatalogo() {
  return invalidar('catalogo:')
}

export function invalidarEstoque() {
  return invalidar('estoque:', 'repor:', 'vendidos:', 'painel:')
}

export function invalidarVendas() {
  return invalidar('dia:', 'painel:', 'repor:', 'vendidos:', 'estoque:')
}

export function invalidarFiado() {
  return invalidar('fiado:')
}
