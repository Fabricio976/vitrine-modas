import { vi } from 'vitest'
import type { FonteDeDados } from '@/lib/assistente/fonte-dados'

/**
 * Uma `FonteDeDados` de teste.
 *
 * Cada método que o teste NÃO declarou lança de propósito, em vez de devolver
 * lista vazia: uma fonte que responde a tudo faria o teste passar mesmo quando
 * o código busca no lugar errado, que é exatamente o erro que ele deveria
 * pegar. Lançando, o teste diz em voz alta o que ele esperava que fosse lido.
 */
export function fonteFalsa(over: Partial<FonteDeDados> = {}): FonteDeDados {
  const naoDeclarado = (metodo: string) =>
    vi.fn(() => {
      throw new Error(
        `fonteFalsa: ${metodo} foi chamada, mas o teste não declarou o que ela devolve.`,
      )
    })

  return {
    listarEstoque: naoDeclarado('listarEstoque'),
    listarMarcas: naoDeclarado('listarMarcas'),
    listarTipos: naoDeclarado('listarTipos'),
    listarPecasSemCusto: naoDeclarado('listarPecasSemCusto'),
    listarOperacoesRecentes: naoDeclarado('listarOperacoesRecentes'),
    pesquisarNaWeb: naoDeclarado('pesquisarNaWeb'),
    ...over,
  }
}
