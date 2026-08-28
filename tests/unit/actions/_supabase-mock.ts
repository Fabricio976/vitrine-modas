export type ResultadoSupabase = { data: unknown; error: { message: string; code?: string } | null }

/**
 * Simula o query builder encadeável do Supabase-js: cada filtro devolve o
 * próprio builder, e tanto `.single()`/`.maybeSingle()` quanto `await query`
 * direto (via `then`) resolvem para `resultado`.
 */
export function criarQueryMock(resultado: ResultadoSupabase) {
  const builder: Record<string, unknown> = {}
  const metodosEncadeaveis = ['select', 'order', 'eq', 'gt', 'gte', 'lt', 'insert', 'update']
  for (const nome of metodosEncadeaveis) builder[nome] = () => builder
  builder.single = () => Promise.resolve(resultado)
  builder.maybeSingle = () => Promise.resolve(resultado)
  builder.then = (
    resolve: (v: ResultadoSupabase) => unknown,
    reject?: (e: unknown) => unknown,
  ) => Promise.resolve(resultado).then(resolve, reject)
  return builder
}

/** Stub mínimo do SupabaseClient: só `from` e `rpc`, os únicos métodos que as actions em escopo chamam. */
export function criarClienteMock(opts: {
  from?: (tabela: string) => unknown
  rpc?: (fn: string, args: unknown) => Promise<ResultadoSupabase>
}) {
  return {
    from: opts.from ?? (() => criarQueryMock({ data: null, error: null })),
    rpc: opts.rpc ?? (() => Promise.resolve({ data: null, error: null })),
  }
}
