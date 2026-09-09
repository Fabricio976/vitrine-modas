import { normalizar } from './texto'

export const TAMANHOS_LETRA = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'UNICO'] as const

const NUMERICO_MIN = 12 // tamanhos infantis comecam aqui
const NUMERICO_MAX = 60 // nada em vestuario passa disso

// Short e sunga vem com numeracao (38/40/42); todo o resto do catalogo usa a
// grade de letras. Lista fixa por ora — sem chamada a IA para casos ambiguos.
// Short, sunga e bermuda vêm com numeração (38/40/42); todo o resto do
// catálogo usa a grade de letras. Lista fixa por ora — sem chamada a IA para
// casos ambíguos.
const TIPOS_TAMANHO_LIVRE = ['SHORT', 'SUNGA', 'BERMUDA']

/** Tipo de peça cujo tamanho deve continuar sendo digitado livre (numeração), em vez do select de letras. */
export function tipoUsaTamanhoLivre(nomeTipo: string): boolean {
  return TIPOS_TAMANHO_LIVRE.includes(normalizar(nomeTipo))
}

// Boné é tamanho único de verdade — nunca teve P/M/G para vestir. Perguntar
// o tamanho (ou pior, deixar cair como pendente por não ter resposta) é
// fricção sem propósito; a grade dele é sempre UNICO.
const TIPOS_SEM_TAMANHO = ['BONE']

/** Tipo de peça que não usa grade de tamanho — a peça é sempre UNICO, sem perguntar. */
export function tipoNaoTemTamanho(nomeTipo: string): boolean {
  return TIPOS_SEM_TAMANHO.includes(normalizar(nomeTipo))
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

/** Comparador pronto pra usar em `.sort()` de qualquer lista com um campo de tamanho. */
export function compararTamanhos(a: string | null, b: string | null): number {
  return peso(a) - peso(b)
}

function peso(tamanho: string | null): number {
  if (tamanho === null) return 10_000 // tamanho pendente vai para o fim
  const t = normalizar(tamanho)

  const indice = (TAMANHOS_LETRA as readonly string[]).indexOf(t)
  if (indice >= 0) return indice // letras primeiro, na ordem da grade

  if (/^\d{1,2}$/.test(t)) return 100 + Number(t) // depois numeros, crescente

  return 9_000 // qualquer coisa nao reconhecida, antes do null
}
