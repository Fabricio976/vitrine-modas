/** Maiúscula, sem acento, espaços colapsados. Espelha public.normalizar() no SQL. */
export function normalizar(txt: string): string {
  return txt
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/** Primeira letra maiúscula, resto intacto — para saída de `toLocaleDateString` e nome próprio. */
export function capitalizar(txt: string): string {
  return txt.charAt(0).toUpperCase() + txt.slice(1)
}

/** Distância de Levenshtein sobre a entrada normalizada. */
export function distancia(a: string, b: string): number {
  const x = normalizar(a)
  const y = normalizar(b)
  if (x === y) return 0

  let anterior = Array.from({ length: y.length + 1 }, (_, i) => i)

  for (let i = 1; i <= x.length; i++) {
    const atual = [i]
    for (let j = 1; j <= y.length; j++) {
      const custo = x[i - 1] === y[j - 1] ? 0 : 1
      atual[j] = Math.min(atual[j - 1] + 1, anterior[j] + 1, anterior[j - 1] + custo)
    }
    anterior = atual
  }

  return anterior[y.length]
}

/**
 * Devolve o candidato existente que a entrada provavelmente queria ser, ou null.
 *
 * Deliberadamente conservador: entrada exata devolve null (não há o que
 * corrigir), e a tolerância cresce com o tamanho — uma edição para nomes
 * curtos, duas para longos. Sugestão errada irrita; sugestão perdida custa
 * apenas uma duplicata, que a ação de fusão ainda resolve.
 */
export function sugerirParecido<T>(
  entrada: string,
  candidatos: T[],
  obterNome: (c: T) => string,
): T | null {
  const alvo = normalizar(entrada)
  if (alvo.length < 3) return null

  let melhor: T | null = null
  let melhorDistancia = Number.POSITIVE_INFINITY

  for (const candidato of candidatos) {
    const d = distancia(alvo, obterNome(candidato))
    if (d === 0) return null
    if (d < melhorDistancia) {
      melhorDistancia = d
      melhor = candidato
    }
  }

  const tolerancia = alvo.length >= 8 ? 2 : 1
  return melhorDistancia <= tolerancia ? melhor : null
}
