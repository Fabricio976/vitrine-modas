# Client-side SWR Cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking. **Before writing any code, pull the current SWR docs via context7**
> (`resolve-library-id` → `query-docs` for `swr`) — do not rely on memorized API
> shapes for `useSWR`, `SWRConfig`, or the global `mutate`; verify signatures
> against the docs you fetch.

**Goal:** Replace the `useEffect` + manual `useState` data-fetching pattern in
every read-heavy screen with `useSWR`, so switching screens via the bottom nav
renders instantly from cache instead of re-fetching and re-showing a loading
spinner every time.

**Architecture:** A global `SWRConfig` provider, a central `chaves.ts` module of
named cache-key functions, a central `invalidar.ts` module of per-domain
invalidation helpers built on SWR's global `mutate`, and per-screen edits that
swap the old fetch pattern for `useSWR` calls using those keys.

**Tech Stack:** Next.js 16 (Turbopack), React 19, TypeScript, `swr` (already
installed — see `package.json`), Vitest.

**Spec:** `docs/superpowers/specs/2026-08-18-vitrine-modas-swr-cache-design.md`
— read this first, it has the full key taxonomy and invalidation map with the
reasoning behind each choice. This plan implements that spec; where anything here
seems to conflict with the spec, the spec is the source of truth for *what*, this
plan is the source of truth for *how/in what order*.

## Global Constraints

- Two guardrail test files already exist and currently fail on missing modules —
  make them pass, do not change their assertions:
  `tests/unit/cache/chaves.test.ts`, `tests/unit/cache/invalidar.test.ts`.
- Do not touch `src/lib/offline/deposito.ts`, `src/lib/offline/fila.ts`, or how
  `TelaVender.tsx` reads its catalog/client list (`lerCatalogo`/`lerClientes`).
  That IndexedDB layer is out of scope — the only edit `TelaVender.tsx` gets is
  one invalidator call after a successful sale (Task 6).
- Do not touch `src/actions/vendas.ts`'s `finalizarVenda` — dead code, unrelated.
- Do not add a spinner/UI treatment for SWR's background revalidation
  (`isValidating`). Only `isLoading` (true on a genuine cache miss) should gate
  the existing "Carregando…" card each screen already renders.
- Every screen keeps its current visual output and behavior exactly as-is —
  this is a data-fetching mechanism swap, not a redesign. If a screen's current
  `useEffect` does something beyond fetching (e.g. computing a derived list,
  guarding against unmount with a `vivo` flag), keep that behavior; `useSWR`
  handles the unmount-guard part for you, so that specific bit of boilerplate
  can go, but any actual business logic in the effect must survive the move.
- Run `npm run lint` and `npx tsc --noEmit` after each task; both must be clean
  before moving to the next task.
- Do not commit anything (no `git` in this repo yet). Leave changes uncommitted.

---

### Task 1: Cache key registry and invalidation helpers

**Files:**
- Create: `src/lib/cache/chaves.ts`
- Create: `src/lib/cache/invalidar.ts`
- Test (already written, currently failing): `tests/unit/cache/chaves.test.ts`,
  `tests/unit/cache/invalidar.test.ts`

**Interfaces:**
- Produces:
  - `chaves: { catalogoMarcas(): string; catalogoTipos(): string; catalogoConfig(): string; estoqueLista(): string; estoquePendentes(): string; diaVendasHoje(): string; diaVendasDoMes(mesIso: string): string; painelResumo(mesIso: string): string; painelDiario(): string; painelPorMarca(mesIso: string): string; reporBaixo(): string; reporParado(): string; vendidosTop(): string; fiadoDevedores(): string; fiadoExtrato(clienteId: string): string }`
  - `invalidarCatalogo(): void`, `invalidarEstoque(): void`, `invalidarVendas(): void`, `invalidarFiado(): void`

- [ ] **Step 1: Read the two failing test files**

Read `tests/unit/cache/chaves.test.ts` and `tests/unit/cache/invalidar.test.ts` in
full — they are the exact contract for Step 2 and Step 3 below. In particular,
note the domain-prefix behavior each `invalidarX()` must have (some domains
overlap on purpose — see the spec's "Cache key taxonomy and invalidation map"
section for why).

- [ ] **Step 2: Implement `chaves.ts`**

Exact string format per key (must match the test file literally):
`catalogo:marcas`, `catalogo:tipos`, `catalogo:config`, `estoque:lista`,
`estoque:pendentes`, `dia:vendas:hoje`, `dia:vendas:${mesIso}`,
`painel:resumo:${mesIso}`, `painel:diario`, `painel:marca:${mesIso}`,
`repor:baixo`, `repor:parado`, `vendidos:top`, `fiado:devedores`,
`fiado:extrato:${clienteId}`.

- [ ] **Step 3: Implement `invalidar.ts`**

Import `mutate` from `swr`. Each `invalidarX()` calls `mutate(predicate)` where
`predicate` accepts any SWR key whose string form starts with one of that
domain's prefixes (see the spec's map — `invalidarEstoque` and `invalidarVendas`
both cover `estoque:`/`repor:`/`vendidos:`/`painel:`, `invalidarVendas`
additionally covers `dia:`). Guard against non-string keys (SWR keys can be
arrays/objects; the predicate must not throw on those — treat them as
non-matching, exactly like the test's last case).

- [ ] **Step 4: Run the guardrail tests**

Run: `npx vitest run tests/unit/cache/`
Expected: both files PASS, all cases green.

- [ ] **Step 5: SWR provider**

Create `src/app/Providers.tsx`:
```tsx
'use client'

import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ revalidateOnFocus: true, dedupingInterval: 3000 }}>
      {children}
    </SWRConfig>
  )
}
```

Verify against context7's current SWR docs that `SWRConfig`'s import path and
the `revalidateOnFocus`/`dedupingInterval` option names are still correct for
the installed version (check `swr`'s version in `package.json`) before writing
this — adjust if the docs show something different.

In `src/app/layout.tsx`, wrap `{children}` (but not `<SincronizadorOffline />`,
which stays a direct sibling) with `<Providers>`:
```tsx
<body>
  <SincronizadorOffline />
  <Providers>{children}</Providers>
</body>
```

- [ ] **Step 6: Verify**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean.

- [ ] **Step 7: Commit point** *(owner triggers — do not run `git commit` yourself)*

---

### Task 2: Migrate `src/app/estoque/page.tsx` (worked example — read this task even when working on later tasks, it's the pattern every other task follows)

**Files:**
- Modify: `src/app/estoque/page.tsx`
- Modify: `src/actions/catalogo.ts` (add invalidator calls at mutation call
  sites — see Step 3)
- Modify: `src/actions/estoque.ts` (no server-side change; the invalidator calls
  for its mutations are added in `estoque/page.tsx` itself, Step 2, since
  that's the only place those actions are currently called from)

**Interfaces:**
- Consumes: `chaves`, `invalidarCatalogo`, `invalidarEstoque` (Task 1)

- [ ] **Step 1: Read the current file**

Read `src/app/estoque/page.tsx` in full. It currently has one `useEffect` that
does `Promise.all([listarEstoque({incluirZerados:true}), listarMarcas(),
listarTipos(), lerConfiguracoes()])` into four `useState`s, plus a `recarregar()`
function called after `ajustarSaldo`/`entradaManual` succeed inside
`TelaAjustarSaldo`/`TelaLancarMercadoria`.

- [ ] **Step 2: Replace the fetch with `useSWR`**

Replace the four `useState`+`useEffect`+`recarregar()` combo with:
```tsx
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque } from '@/lib/cache/invalidar'

// inside the component:
const { data: itens = [], isLoading: carregandoItens } = useSWR(chaves.estoqueLista(), () => listarEstoque({ incluirZerados: true }))
const { data: marcas = [], mutate: mutateMarcas } = useSWR(chaves.catalogoMarcas(), listarMarcas)
const { data: tipos = [], mutate: mutateTipos } = useSWR(chaves.catalogoTipos(), listarTipos)
const { data: configuracoes = { margemPadrao: 120, arredondamento: 'centavo_90' as const } } = useSWR(chaves.catalogoConfig(), lerConfiguracoes)
const carregando = carregandoItens
```
(Keep the exact default values the current code uses for `configuracoes` — check
the file before assuming the literal above is complete/correct.)

Every place the old code called `setItens`/`setMarcas`/`setTipos` after a
mutation (`recarregar()`, `onMarcaCriada`, `onTipoCriado`, and the callbacks
passed into `TelaAjustarSaldo`/`TelaLancarMercadoria`) is replaced by calling
the relevant `invalidarX()` from `@/lib/cache/invalidar` instead — SWR
re-fetches and the local `data` updates on its own once the mutation's promise
resolves. Concretely: after `ajustarSaldo`/`entradaManual` succeed, call
`invalidarEstoque()`; after `criarMarca`/`acharOuCriarTipo` succeed (inside
`TelaLancarMercadoria`'s `tentarLancar`), call `invalidarCatalogo()`.

`totalPecas`/`filtrados` (currently `useMemo` over the `itens` state) keep working
unchanged — they only need `itens` to be an array, which the `data = []` default
above guarantees even before the first load resolves.

- [ ] **Step 3: Add invalidation to the mutating actions' call sites**

`criarMarca` and `acharOuCriarTipo` (`src/actions/catalogo.ts`) are Server
Actions — they cannot import `swr`'s `mutate` themselves. The invalidator call
belongs in the **client** code that calls them (already covered in Step 2 above,
inside `estoque/page.tsx`). Do not add anything to `catalogo.ts` itself; this
step is a reminder to double check every call site of `criarMarca`/
`acharOuCriarTipo` across the whole app gets the same treatment (see Task 3,
`estoque/nota/page.tsx` also calls these).

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean.

Run `npm run dev`, open `/estoque`, confirm the list renders. Open `/estoque`,
navigate to `/dia` via the Doca, navigate back to `/estoque` — the list should
appear with no "Carregando…" flash the second time (SWR serving from cache while
it revalidates silently). Adjust a saldo, confirm the list updates after saving.

- [ ] **Step 5: Commit point** *(owner triggers)*

---

### Task 3: Migrate `src/app/estoque/nota/page.tsx` and `src/app/estoque/pendentes/page.tsx`

**Files:**
- Modify: `src/app/estoque/nota/page.tsx`
- Modify: `src/app/estoque/pendentes/page.tsx`

**Interfaces:**
- Consumes: `chaves.catalogoMarcas`, `chaves.catalogoTipos`,
  `chaves.estoqueLista`, `invalidarCatalogo`, `invalidarEstoque` (Task 1)

- [ ] **Step 1: `estoque/nota/page.tsx`**

This screen currently fetches `listarMarcas()`/`listarTipos()` once on mount into
local state (used to populate datalists and to let `tentarResolverMarca`/
`confirmar` grow the arrays locally after creating a new marca/tipo mid-wizard —
see the existing `setMarcas`/`setTipos` calls inside `tentarResolverMarca` and
`confirmar`). Replace the initial `useEffect` fetch with
`useSWR(chaves.catalogoMarcas(), listarMarcas)` /
`useSWR(chaves.catalogoTipos(), listarTipos)` (sharing the exact same cache
entries `estoque/page.tsx` uses — that's the point: opening Nota after Estoque
should not re-fetch marcas/tipos at all).

The wizard's own local-array-growing logic (`tiposConhecidos`/
`resolvidosNesteLote` inside `confirmar()`, and the `setMarcas`/`setTipos` calls
after creating a brand/type) must stay — that's wizard-local optimistic state for
the *current in-progress nota*, not a cache concern. In addition to keeping that
local state update, also call `invalidarCatalogo()` once after a new
marca/tipo is created, so the shared SWR cache picks it up too (otherwise
`estoque/page.tsx`'s `marcas`/`tipos` would go stale until its own next
background revalidation). After `importarNota` succeeds, call
`invalidarEstoque()` before `router.push('/estoque')`.

- [ ] **Step 2: `estoque/pendentes/page.tsx`**

Replace its `useEffect` fetch of `listarEstoque({incluirZerados:false})` with
`useSWR(chaves.estoquePendentes(), () => listarEstoque({incluirZerados:false}))`,
filtering `pendenteTamanho` client-side same as today. Replace `recarregar()`
(currently called from `CartaoDistribuir`'s `onResolvido`) with `invalidarEstoque()`.

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit && npm run lint`. Manually: open `/estoque`, then
`/estoque/nota` — marcas/tipos should render with no loading flash (cache hit
from Task 2's fetch). Resolve a pending size in `/estoque/pendentes`, confirm
`/estoque`'s list (and its own pending-items banner) reflects it after
navigating back.

- [ ] **Step 4: Commit point** *(owner triggers)*

---

### Task 4: Migrate `src/app/dia/page.tsx`, wire vendas invalidation into the sale/estorno paths

**Files:**
- Modify: `src/app/dia/page.tsx`
- Modify: `src/lib/offline/sincronizar.ts`
- Modify: `src/app/TelaVender.tsx`

**Interfaces:**
- Consumes: `chaves.diaVendasHoje`, `chaves.diaVendasDoMes`, `invalidarVendas`,
  `invalidarFiado` (Task 1)

- [ ] **Step 1: `dia/page.tsx`**

Read the file. It fetches `listarVendasDoDia()` for the current month or
`listarVendasDoMes(mesIso)` for past months (month-nav state), grouped by day.
Replace with `useSWR(mesAtual ? chaves.diaVendasHoje() : chaves.diaVendasDoMes(mesIso), () => mesAtual ? listarVendasDoDia() : listarVendasDoMes(mesIso))`
— check the file's existing month-nav variable names before assuming
`mesAtual`; use whatever the file already calls "is this the current month"
(or reconstruct the equivalent condition from what's already there).
After `estornarVenda` succeeds (in the venda-detail sub-screen), call
`invalidarVendas()`; if the estornada venda had a `fiado` payment, also call
`invalidarFiado()` (check how the file currently detects a fiado payment on a
venda — reuse that, don't invent a new check).

- [ ] **Step 2: `src/lib/offline/sincronizar.ts`**

This is the one place a sale actually completes — it talks to the
`registrar_venda` RPC directly from the browser, not through a Server Action, so
it's the only code that can know synchronously that a sale succeeded. In
`venderAgora`, on the `resultado === 'ok'` branch (right before
`return { id: venda.id, enviada: true }`), call `invalidarVendas()`; if
`pagamentos` includes a `forma === 'fiado'` entry, also call `invalidarFiado()`.
Do the same in `sincronizarFila`'s loop, on its `resultado === 'ok'` branch
(right before `await removerDaFila(venda.id); continue`) — check `venda.pagamentos`
there for the same fiado condition.

`sincronizar.ts` is not a React component and cannot call the SWR hook form of
`mutate`; it must use the same `invalidarVendas`/`invalidarFiado` functions from
`@/lib/cache/invalidar` (they call SWR's *global* `mutate`, which works from
anywhere, not just inside components — that's why Task 1 built them that way).

- [ ] **Step 3: `TelaVender.tsx`**

This file already imports `venderAgora` from `@/lib/offline/sincronizar` — no
new invalidation call is needed here since Step 2 put it inside `venderAgora`
itself. Read the file to confirm nothing else in it duplicates a fetch this plan
already covers elsewhere; if it does not, this file needs **no edit** — leave it
alone and note that in your task summary.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npm run lint`. Manually: complete a sale on `/`
(Vender), navigate to `/dia`, confirm the new sale appears without a manual
refresh being required (SWR cache was invalidated by Step 2, `/dia`'s `useSWR`
refetches). Estornar a venda from `/dia`, confirm it updates.

- [ ] **Step 5: Commit point** *(owner triggers)*

---

### Task 5: Migrate the reporting cluster — `mais/painel`, `mais/repor`, `mais/vendidos`, `mais/fechamento`

**Files:**
- Modify: `src/app/mais/painel/page.tsx`
- Modify: `src/app/mais/repor/page.tsx`
- Modify: `src/app/mais/vendidos/page.tsx`
- Modify: `src/app/mais/fechamento/page.tsx`

**Interfaces:**
- Consumes: `chaves.painelResumo`, `chaves.painelDiario`, `chaves.painelPorMarca`,
  `chaves.diaVendasDoMes`, `chaves.reporBaixo`, `chaves.reporParado`,
  `chaves.vendidosTop` (Task 1)

- [ ] **Step 1: `mais/painel/page.tsx`**

Read the file — it fetches, in one `Promise.all` inside a single `useEffect`:
`resumoDoMes(mesIso)`, `resumoDoMes(mesAnteriorIso)`, `vendasPorDia(14)`,
`listarVendasDoMes(mesIso)`, `receitaPorMarca(mesIso)`, and 6 months of
`resumoDoMes(m)` for the evolution tab. Convert each into its own `useSWR` call:
- `useSWR(chaves.painelResumo(mesIso), () => resumoDoMes(mesIso))`
- `useSWR(chaves.painelResumo(mesAnteriorIso), () => resumoDoMes(mesAnteriorIso))`
- `useSWR(chaves.painelDiario(), () => vendasPorDia(14))`
- `useSWR(chaves.diaVendasDoMes(mesIso), () => listarVendasDoMes(mesIso))` (this
  is the exact same key `dia/page.tsx` uses for the current month — sharing it
  is intentional)
- `useSWR(chaves.painelPorMarca(mesIso), () => receitaPorMarca(mesIso))`
- The 6-month evolution array: one `useSWR(chaves.painelResumo(m), () => resumoDoMes(m))`
  per month, called from a small mapped component or `useSWR` with an array
  fetcher — pick whichever keeps the file's existing `meses: MesEvolucao[]`
  shape working with minimal structural change; if you use one `useSWR` per
  month, that's 6 hook calls inside a fixed-length loop the component always
  renders the same way, which is fine — just don't put a `useSWR` call inside a
  conditionally-rendered branch (React's rules of hooks).

Combine the individual `isLoading` flags into the single `carregando` boolean
the render logic already branches on.

- [ ] **Step 2: `mais/repor/page.tsx`, `mais/vendidos/page.tsx`**

Straightforward one-key-per-fetch replacements: `useSWR(chaves.reporBaixo(),
estoqueBaixo)`, `useSWR(chaves.reporParado(), estoqueParado)`,
`useSWR(chaves.vendidosTop(), () => maisVendidos(20))` (check the current call's
argument — Task file said 20 in the earlier prototype work; verify against
`mais/vendidos/page.tsx`'s current code, don't assume).

- [ ] **Step 3: `mais/fechamento/page.tsx`**

Read the file first — it wasn't described in the spec's key table because it
wasn't fully inventoried during design. Identify what Server Action(s) it calls
on mount, add the matching key(s) to `src/lib/cache/chaves.ts` if genuinely
missing (follow the same `dominio:algo` naming convention as everything else,
and add a case to `chaves.test.ts` for it), and migrate it the same way as the
other screens in this task. If it turns out to reuse `resumoDoMes`/`painelResumo`
for the current month, reuse that exact key rather than inventing a new one.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npm run lint`. Manually: visit `/mais/painel`, `/mais/repor`,
`/mais/vendidos`, `/mais/fechamento`, then navigate away and back to each via
`/mais` — confirm no loading flash on the second visit within the same session.

- [ ] **Step 5: Commit point** *(owner triggers)*

---

### Task 6: Migrate the fiado cluster — `mais/fiado`, `mais/fiado/[id]`, `mais/page.tsx`'s badge, and wire `invalidarFiado`

**Files:**
- Modify: `src/app/mais/fiado/page.tsx`
- Modify: `src/app/mais/fiado/[id]/page.tsx`
- Modify: `src/app/mais/page.tsx`

**Interfaces:**
- Consumes: `chaves.fiadoDevedores`, `chaves.fiadoExtrato`, `invalidarFiado`
  (Task 1)

- [ ] **Step 1: `mais/fiado/page.tsx`**

Replace the `listarDevedores()` fetch with
`useSWR(chaves.fiadoDevedores(), listarDevedores)`.

- [ ] **Step 2: `mais/fiado/[id]/page.tsx`**

Replace its fetch (client + `extratoDoCliente(clienteId)`, currently done with an
inline `Promise.all(...).then()` inside `useEffect` to satisfy
`react-hooks/set-state-in-effect`, per this project's established pattern — keep
that same inline-effect approach if `useSWR`'s own mount-effect doesn't trigger
the same lint rule; if it does, resolve it the same way this codebase already
resolved it elsewhere) with
`useSWR(chaves.fiadoExtrato(clienteId), () => extratoDoCliente(clienteId))`.
After `receberPagamento` succeeds (in the receive-payment sub-view), call
`invalidarFiado()` instead of whatever local refetch it currently does.

- [ ] **Step 3: `mais/page.tsx`**

Its devedor-count badge currently calls `listarDevedores()` directly in a
`useEffect`. Replace with `useSWR(chaves.fiadoDevedores(), listarDevedores)` —
this shares the cache entry with `mais/fiado/page.tsx`, so the badge count and
the full list never disagree.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit && npm run lint`. Manually: receive a fiado payment on
`/mais/fiado/[id]`, confirm both that screen's balance and `/mais/fiado`'s list
and `/mais`'s badge count update after navigating between them (no manual
reload needed).

- [ ] **Step 5: Commit point** *(owner triggers)*

---

### Task 7: Full-project verification

- [ ] **Step 1: Full test suite**

Run: `npm test`
Expected: PASS, including the two guardrail files from Task 1 and everything
that already existed (110 tests as of this plan's writing — the count should
only grow if you added a `chaves.test.ts` case in Task 5 Step 3, never shrink).

- [ ] **Step 2: Type check and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: clean.

- [ ] **Step 3: Production build**

Run: `npm run build`
Expected: succeeds, same route list as before this plan (no route added or
removed by this work).

- [ ] **Step 4: Manual smoke pass**

Run: `npm run dev`. Walk every route touched by this plan
(`/estoque`, `/estoque/nota`, `/estoque/pendentes`, `/dia`, `/mais`,
`/mais/painel`, `/mais/repor`, `/mais/vendidos`, `/mais/fechamento`,
`/mais/fiado`, `/mais/fiado/[id]`) once, then a second time via the Doca /
in-app links (not a hard reload) — confirm the second visit to each renders
with no "Carregando…" flash. Note any screen where that's not true in your task
summary; do not silently leave it broken.

- [ ] **Step 5: Commit point** *(owner triggers — do not run `git commit`
  yourself; this repo has no git history yet, so do not run `git init` either)*
