import { vi } from 'vitest'

export type ResultadoSupabase = { data: unknown; error: { message: string; code?: string } | null }

export type Chamada = [metodo: string, ...args: unknown[]]

/**
 * Simula o query builder encadeável do Supabase-js: cada filtro devolve o
 * próprio builder, e tanto `.single()`/`.maybeSingle()` quanto `await query`
 * direto (via `then`) resolvem para `resultado`.
 *
 * Cada filtro/ordem fica em `chamadas`: o resultado é fixo, então só conferindo
 * as chamadas o teste prova a regra que mora na query (status concluída,
 * saldo > 0, ordem) — sem isso a action passava com a query errada.
 */
export function criarQueryMock(resultado: ResultadoSupabase) {
  const chamadas: Chamada[] = []
  const builder: Record<string, unknown> = { chamadas }
  const metodosEncadeaveis = ['select', 'order', 'eq', 'gt', 'gte', 'lt', 'insert', 'update']
  for (const nome of metodosEncadeaveis) {
    builder[nome] = (...args: unknown[]) => {
      chamadas.push([nome, ...args])
      return builder
    }
  }
  builder.single = () => Promise.resolve(resultado)
  builder.maybeSingle = () => Promise.resolve(resultado)
  builder.then = (
    resolve: (v: ResultadoSupabase) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(resultado).then(resolve, reject)
  return builder as Record<string, unknown> & { chamadas: Chamada[] }
}

/** Stub mínimo do SupabaseClient: só `from` e `rpc`, os únicos métodos que as actions em escopo chamam. */
export function criarClienteMock(opts: {
  from?: (tabela: string) => unknown
  rpc?: (fn: string, args: unknown) => Promise<ResultadoSupabase>
  auth?: unknown
}) {
  return {
    auth: opts.auth ?? { getUser: () => Promise.resolve({ data: { user: { id: 'usuario-teste' } }, error: null }) },
    from: opts.from ?? (() => criarQueryMock({ data: null, error: null })),
    rpc: opts.rpc ?? (() => Promise.resolve({ data: null, error: null })),
  }
}

export function clienteComQuery(resultado: ResultadoSupabase) {
  const query = criarQueryMock(resultado)
  const from = vi.fn(() => query)
  return { cliente: criarClienteMock({ from }), from, query }
}
