import { normalizar } from './texto'

export const TAMANHOS_LETRA = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'UNICO'] as const

const NUMERICO_MIN = 12 // tamanhos infantis comecam aqui
const NUMERICO_MAX = 60 // nada em vestuario passa disso

// Short e sunga vem com numeracao (38/40/42); todo o resto do catalogo usa a
// grade de letras. Lista fixa por ora — sem chamada a IA para casos ambiguos.
const TIPOS_TAMANHO_LIVRE = ['SHORT', 'SUNGA']

/** Tipo de peça cujo tamanho deve continuar sendo digitado livre (numeração), em vez do select de letras. */
export function tipoUsaTamanhoLivre(nomeTipo: string): boolean {
  return TIPOS_TAMANHO_LIVRE.includes(normalizar(nomeTipo))
}

export function ehTamanho(txt: string): boolean {
  const t = normalizar(txt)
  if ((TAMANHOS_LETRA as readonly string[]).includes(t)) return true

  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t)
    return n >= NUMERICO_MIN && n <= NUMERICO_MAX
  }

  return false
}

export function ordenarTamanhos(tamanhos: (string | null)[]): (string | null)[] {
  return [...tamanhos].sort((a, b) => peso(a) - peso(b))
}

function peso(tamanho: string | null): number {
  if (tamanho === null) return 10_000 // tamanho pendente vai para o fim
  const t = normalizar(tamanho)

  const indice = (TAMANHOS_LETRA as readonly string[]).indexOf(t)
  if (indice >= 0) return indice // letras primeiro, na ordem da grade

  if (/^\d{1,2}$/.test(t)) return 100 + Number(t) // depois numeros, crescente

  return 9_000 // qualquer coisa nao reconhecida, antes do null
}
