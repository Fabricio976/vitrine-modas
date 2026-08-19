# Client-side data cache (SWR) — Design Spec

## Problem

Every screen in the frontend (`'use client'` components under `src/app/**`) fetches
its data with a `useEffect` that calls one or more Server Actions on mount, backed
by a local `useState` and a manual `carregando` flag. There is no cache shared
across screens or across visits to the same screen: navigating away and back via
the bottom nav ("Doca") always re-fetches everything and always shows a
"Carregando…" flash, even when nothing changed. This is the reported pain point —
perceived load time when switching screens, not Supabase cost or architecture
hygiene per se.

One screen (`TelaVender.tsx`, the sales flow) already solves a *different* problem
the same way many apps solve caching: it reads from a local IndexedDB deposit
(`src/lib/offline/deposito.ts`) kept in sync by `src/lib/offline/sincronizar.ts` and
`src/app/sincronizador.tsx`. That layer exists for offline resilience (the store's
wifi drops mid-sale), not for perceived speed, and is out of scope here.

## Goal

Add a client-side cache (SWR) to the ~10 remaining screens so that revisiting a
screen — or visiting a *different* screen that reads the same data (e.g. `marcas`/
`tipos`, read by both `/estoque` and `/estoque/nota`) — renders instantly from
cache while SWR revalidates in the background, instead of re-fetching and
re-showing a loading state every time.

## Non-goals

- Replacing or touching the offline IndexedDB layer used by `TelaVender.tsx` /
  `sincronizador.tsx`. That stays exactly as it is.
- Any backend/RPC/migration change. Every Server Action keeps its current
  signature; SWR only changes how the client calls and caches them.
- `src/actions/vendas.ts`'s `finalizarVenda` is dead code (no imports anywhere in
  `src/`) — not touched, not relevant to this work.

## Architecture

- New dependency: `swr`.
- New `src/app/Providers.tsx` (`'use client'`), wrapping `{children}` in
  `RootLayout` (`src/app/layout.tsx`) with `<SWRConfig value={{ revalidateOnFocus:
  true, dedupingInterval: 3000 }}>`. `layout.tsx` stays a server component (it
  exports `metadata`/`viewport`); `Providers` is the only new client boundary.
- `src/lib/cache/chaves.ts` — one named function per cache key, parameterized
  where the underlying Server Action takes parameters (e.g. month, client id).
  Every `useSWR` call across the app imports its key from here; no inline string
  keys anywhere else.
- `src/lib/cache/invalidar.ts` — one function per data domain
  (`invalidarCatalogo`, `invalidarEstoque`, `invalidarVendas`, `invalidarFiado`),
  each calling SWR's global `mutate` with a key-matcher predicate over the
  `chaves.ts` prefixes for that domain. Called after every mutating action,
  including from code that doesn't itself use SWR (`TelaVender.tsx`,
  `src/lib/offline/sincronizar.ts`).
- Every screen's `useEffect` + `useState(carregando)` + `useState(data)` triplet
  is replaced by one `useSWR(chave, fetcher)` call per independent piece of data
  (not one call per screen) — this is what lets `/estoque` and `/estoque/nota`
  share the `marcas`/`tipos` cache entry.

## Cache key taxonomy and invalidation map

| Key (via `chaves.ts`) | Params | Fetcher | Read by |
|---|---|---|---|
| `catalogo:marcas` | — | `listarMarcas()` | estoque, estoque/nota |
| `catalogo:tipos` | — | `listarTipos()` | estoque, estoque/nota |
| `catalogo:config` | — | `lerConfiguracoes()` | estoque |
| `estoque:lista` | — | `listarEstoque({incluirZerados:true})` | estoque |
| `estoque:pendentes` | — | `listarEstoque({incluirZerados:false})`, filtered to `pendenteTamanho` | estoque/pendentes |
| `dia:vendas:hoje` | — | `listarVendasDoDia()` | dia (current month view) |
| `dia:vendas:{mesIso}` | mesIso | `listarVendasDoMes(mesIso)` | dia (past months), painel (ticket médio count) |
| `painel:resumo:{mesIso}` | mesIso | `resumoDoMes(mesIso)` | painel (current + previous + 6 months) |
| `painel:diario` | — | `vendasPorDia(14)` | painel |
| `painel:marca:{mesIso}` | mesIso | `receitaPorMarca(mesIso)` | painel |
| `repor:baixo` | — | `estoqueBaixo()` | mais/repor |
| `repor:parado` | — | `estoqueParado()` | mais/repor |
| `vendidos:top` | — | `maisVendidos(20)` | mais/vendidos |
| `fiado:devedores` | — | `listarDevedores()` | mais/fiado, mais (badge count) |
| `fiado:extrato:{clienteId}` | clienteId | `extratoDoCliente(clienteId)` | mais/fiado/[id] |

Invalidation is deliberately coarse (domain-wide, not per-exact-dependent-key) —
this is a low-traffic internal tool; one extra background refetch after a mutation
is free, and a simple mental model ("any stock change refreshes the whole
reporting cluster") is worth more than precision here.

- `invalidarCatalogo()` → `catalogo:*`. Called from `criarMarca`,
  `acharOuCriarTipo` (both in `src/actions/catalogo.ts`) call sites.
- `invalidarEstoque()` → `estoque:*`, `repor:*`, `vendidos:*`, `painel:*`. Called
  from `entradaManual`, `ajustarSaldo`, `distribuirTamanhos` (`estoque.ts`) and
  `importarNota` (`nota.ts`) call sites.
- `invalidarVendas()` → `dia:*`, `painel:*`, `repor:*`, `vendidos:*`,
  `estoque:*`. Called from `estornarVenda` (`vendas.ts`) call site, and from
  `venderAgora`/`sincronizarFila` in `src/lib/offline/sincronizar.ts` on the
  `resultado === 'ok'` branch (a sale is not a Server Action — it goes straight
  from the browser to the `registrar_venda` RPC, so this is the only place that
  can know a sale succeeded).
- `invalidarFiado()` → `fiado:*`. Called from `receberPagamento` (`fiado.ts`)
  call site, and from the same `venderAgora`/`sincronizarFila` success branch
  when the sale includes a `fiado` payment.

All four invalidator calls happen in the **client** component after the action's
promise resolves without an error — Server Actions (`'use server'`) cannot import
`mutate` from `swr` themselves.

## Per-screen migration list

`src/app/estoque/page.tsx`, `src/app/estoque/nota/page.tsx`,
`src/app/estoque/pendentes/page.tsx`, `src/app/dia/page.tsx`,
`src/app/mais/page.tsx`, `src/app/mais/painel/page.tsx`,
`src/app/mais/vendidos/page.tsx`, `src/app/mais/repor/page.tsx`,
`src/app/mais/fechamento/page.tsx`, `src/app/mais/fiado/page.tsx`,
`src/app/mais/fiado/[id]/page.tsx`.

Plus two invalidation-only edits (no SWR read migration): `src/app/TelaVender.tsx`
(after `venderAgora` resolves with `enviada: true`) and
`src/lib/offline/sincronizar.ts` (`venderAgora`/`sincronizarFila`, on `'ok'`).

`carregando` UI stays: `useSWR`'s `isLoading` is true only on a true cache miss
(first-ever load), which is exactly when today's "Carregando…" card should still
show. `isValidating` (background refetch, cached data already on screen) does not
need its own UI treatment — SWR's default behavior (keep showing cached data,
swap silently when the revalidation resolves) is correct here.

## Error handling

No change. Every Server Action already swallows its own errors internally
(`console.error` + a safe empty/null fallback) and never throws — SWR's `error`
state will not populate under normal operation. Not introducing new error UI here.

## Testing

`chaves.ts` and `invalidar.ts` are the only pieces here that are pure enough to
be worth a guardrail unit test before handing this off:
`tests/unit/cache/chaves.test.ts` (keys are stable strings, correctly
parameterized, and distinct across different param values) and
`tests/unit/cache/invalidar.test.ts` (each `invalidarX()` calls SWR's `mutate`
with a matcher that accepts exactly the keys in its domain and rejects the
others). These do not constrain how any individual screen is wired to `useSWR` —
that part is intentionally left to the implementer.
