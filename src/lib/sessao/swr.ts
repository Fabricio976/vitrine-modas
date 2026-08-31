import type { BareFetcher, Middleware } from 'swr'
import { aguardarSessao, type Veredito } from '@/lib/sessao/portao'

/** Lançado quando a busca foi barrada por não haver sessão. O redirect para /login já está a caminho. */
export class SessaoAusente extends Error {
  constructor() {
    super('sem sessão')
    this.name = 'SessaoAusente'
  }
}

/**
 * Envolve o fetcher para que nenhuma busca saia antes do veredito da sessão.
 *
 * 'indefinido' NÃO barra a busca de propósito: offline ela vai falhar de
 * qualquer jeito, e o erro que a tela mostra tem que ser o erro real da rede.
 * Trocar por um erro sintético aqui esconderia a causa.
 */
export function envolverFetcher<Data>(
  fetcher: BareFetcher<Data>,
  aguardar: () => Promise<Veredito>,
): BareFetcher<Data> {
  return async (...args) => {
    const veredito = await aguardar()
    if (veredito.estado === 'sem-sessao') throw new SessaoAusente()
    return fetcher(...args)
  }
}

export function criarMiddlewareSessao(aguardar: () => Promise<Veredito> = aguardarSessao): Middleware {
  return (useSWRNext) => (chave, fetcher, config) =>
    useSWRNext(chave, fetcher ? envolverFetcher(fetcher, aguardar) : fetcher, config)
}
