# Vitrine Modas — Offline Sale Implementation Plan (Phase 6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the store finish a sale with the wi-fi down. The sale is written to the phone, the stock count on the phone is decremented, and everything uploads by itself when the connection returns — without ever duplicating a sale or landing it on the wrong day.

**Architecture:** The sale write moves from a Server Action to the **browser**. A Server Action is a network POST; offline it simply fails. The `registrar_venda` RPC is already `security invoker` with `grant execute to authenticated`, so `@supabase/ssr`'s browser client can call it directly with the employee's JWT and RLS still applies — no new database permission is needed. IndexedDB holds two things: a snapshot of the catalogue (so the piece can be found) and a queue of unsent sales. Each queued sale carries a **client-generated `uuid`** (so a lost response cannot create the sale twice) and its **real timestamp** (so a Tuesday sale uploaded Wednesday still closes Tuesday's day). The service worker, which Phase 4 left as a deliberate no-op, starts caching the app shell.

**Safety comes from the store's own shape:** only one person works the counter at a time, so there is exactly one writer. That is what makes a local stock count trustworthy — nobody else is decrementing it behind your back. This plan is only correct under that assumption; if the store ever runs two employees on two phones at once, the conflict rules below stop being adequate and this needs revisiting.

**Tech Stack:** Service Worker (Cache API) · IndexedDB (raw, no new dependency) · `@supabase/ssr` browser client · Supabase Postgres RPC · Vitest

**Spec:** `docs/superpowers/specs/2026-08-16-vitrine-modas-inventory-design.md`, amended by the owner's decision on 2026-08-17: the shop runs on wi-fi that occasionally drops, one person at a time, and offline selling is wanted.

Screens are prototyped at `https://claude.ai/code/artifact/b916a92d-1cb8-45f6-9112-91ebc347bac5` — `G2` (selling with the offline banner) and `G3` (the send queue).

**Depends on:** Phase 5 (`2026-08-18-vitrine-modas-fiado.md`). `registrar_venda` must already have the `(p_itens jsonb, p_pagamentos jsonb)` shape before this plan extends it.

**Supersedes:** the "No offline data caching" constraint in `2026-08-16-vitrine-modas-relatorios-pwa.md`. That decision was taken before the owner confirmed one-person staffing; Task 4 replaces the no-op service worker written there.

## Global Constraints

- **Node.js 24**, TypeScript ≥ 5.9, Next.js 16.3.1, React 19.2.8 — unchanged.
- **A queued sale is never silently dropped.** The goods left the shop and the money changed hands; the database refusing the row does not undo that. Every failure path ends in either "uploaded" or "visible on screen as needing attention" — never "gone".
- **Every queued sale carries its own `uuid` and its own `criado_em`.** Generated on the phone at the moment of sale, not on the server at the moment of upload.
- **Sync is idempotent.** Re-sending a sale that already arrived returns the existing id and changes nothing.
- **The pending counter is always visible while the queue is non-empty.** A sale that exists only on one phone is the single real risk of this feature; hiding the count would hide the risk.
- **No new runtime dependency.** IndexedDB is used through a small local wrapper, not a library.
- **Never run `git commit` without the owner's explicit request.**

---

## The one hard trade-off in this plan

`itens_estoque.saldo` currently carries `check (saldo >= 0)`. That constraint is what makes a normal oversell impossible, and it is good.

But it also means: if a sale is made offline against a stale snapshot and the real balance turns out to be 0, the upload fails with `23514` and **the transaction aborts entirely**. The store would have a sale that physically happened and cannot be recorded.

**Decision: the rule moves from the table into the RPC.** The table constraint is dropped; `registrar_venda` enforces `saldo >= 0` itself on the normal path (identical behaviour, same error), and skips the guard only when the caller declares `p_origem = 'offline'`. An offline sale that outruns the stock drives the balance negative and lands on a "conferir" list.

Why negative rather than clamping to zero: the ledger has to stay arithmetically true. `movimentos_estoque.saldo_apos` must equal the previous balance minus the quantity, or the ledger stops reconciling and every audit after it is worthless. A negative balance is not corruption — it is the system saying *the count is wrong, go count the rack*, which is exactly the fact the owner needs.

The cost is real and worth naming: a bug elsewhere that previously hit a hard database wall will now be caught one layer further out, in PL/pgSQL. Task 3 adds tests that pin the online path's behaviour so that layer cannot rot silently.

**A second, subtler consequence surfaced while writing Task 3's tests, and is worth naming explicitly:** `movimentos_estoque.criado_em` can now be backdated (it takes the offline sale's real timestamp, not the upload time). That means **`criado_em` order and insertion order can diverge** — an offline sale from yesterday, uploaded today, gets a `criado_em` earlier than movements that were actually written before it. `saldo_apos` on each row is still correct for the moment it was *written* (the RPC always reads the live balance at execution time), but a report that walks `movimentos_estoque` sorted by `criado_em` expecting `saldo_apos` to move monotonically will see it jump around near any backdated row.

The invariant that stays true regardless — and the one every report should rely on — is: **the sum of every `quantidade` for an item always equals that item's current `saldo`.** That holds unconditionally, because every delta was applied atomically at its own moment of execution. Task 3's test was rewritten to check exactly this instead of the (false) chronological-walk version. Any future screen that reconstructs a balance history from this table should do the same — sum deltas up to a point in insertion order, never assume `criado_em` order is execution order.

---

## File Structure

```
supabase/migrations/
└── <ts>_venda_offline.sql        # saldo check -> RPC, p_venda_id/p_criado_em/p_origem, vw_estoque_negativo
src/
├── lib/offline/
│   ├── fila.ts                   # pure: what to retry, what is a conflict, what order
│   ├── deposito.ts               # IndexedDB I/O — catalogue snapshot + queue
│   └── sincronizar.ts            # the sync engine; talks to Supabase from the browser
└── app/
    ├── layout.tsx                # MODIFIED: mount the sync component
    └── sincronizador.tsx          # client component: drains the queue, shows the counter
public/
└── sw.js                         # REPLACED: app-shell cache instead of the Phase 4 no-op
tests/
├── unit/offline/
│   └── fila.test.ts
└── integracao/
    └── offline.test.ts
```

**Three exports in this plan have no caller inside it, and that is intentional** — they are the surface the sale screens consume in the frontend phase, and deleting them as "dead code" would break that phase:

| Export | Screen that will call it |
|---|---|
| `lerCatalogo()` | `B1`–`B3`, to find the piece while offline |
| `lerClientes()` | `F2`, to pick who is taking fiado while offline |
| `venderAgora()` | `B5` / `F1`, replacing the `finalizarVenda` Server Action on the sale path |

`fila.ts` is separated from `deposito.ts` on purpose: the decisions (retry / conflict / give up, and in what order) are pure functions that can be unit-tested with no browser and no database, and they are the part where a mistake loses a real sale. `deposito.ts` stays thin enough to verify by eye.

---

### Task 1: Sync-decision logic

**Files:**
- Create: `src/lib/offline/fila.ts`
- Test: `tests/unit/offline/fila.test.ts`

**Interfaces:**
- Consumes: `Pagamento` from `@/lib/pagamentos` (Phase 5, Task 1).
- Produces:
  - `type ItemFila = { itemId: string; quantidade: number; precoUnitario: number; descontoUnitario: number }`
  - `type VendaNaFila = { id: string; criadoEm: string; itens: ItemFila[]; pagamentos: Pagamento[]; tentativas: number; ultimoErro: string | null }`
  - `type Desfecho = 'repetir' | 'conflito' | 'ja_existe'`
  - `classificarErro(codigo: string | undefined, mensagem: string): Desfecho`
  - `ordenarParaEnvio(fila: VendaNaFila[]): VendaNaFila[]`
  - `deveDesistir(venda: VendaNaFila): boolean`

- [ ] **Step 1: Write the failing test**

```typescript
// tests/unit/offline/fila.test.ts
import { describe, it, expect } from 'vitest'
import {
  classificarErro, ordenarParaEnvio, deveDesistir,
  type VendaNaFila,
} from '@/lib/offline/fila'

function venda(over: Partial<VendaNaFila> = {}): VendaNaFila {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    criadoEm: '2026-08-17T18:00:00.000Z',
    itens: [{ itemId: 'i1', quantidade: 1, precoUnitario: 100, descontoUnitario: 0 }],
    pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    tentativas: 0,
    ultimoErro: null,
    ...over,
  }
}

describe('classificarErro', () => {
  it('trata falha de rede como repetir — a internet volta', () => {
    expect(classificarErro(undefined, 'Failed to fetch')).toBe('repetir')
    expect(classificarErro(undefined, 'NetworkError when attempting to fetch resource')).toBe('repetir')
  })

  it('trata erro de servidor como repetir', () => {
    expect(classificarErro('503', 'Service Unavailable')).toBe('repetir')
    expect(classificarErro('PGRST301', 'JWT expired')).toBe('repetir')
  })

  it('trata id ja gravado como sucesso, nao como erro', () => {
    // A resposta se perdeu na primeira tentativa; a venda ja esta no banco.
    expect(classificarErro('23505', 'duplicate key value violates unique constraint "vendas_pkey"')).toBe('ja_existe')
  })

  it('trata estoque insuficiente como conflito para pessoa resolver', () => {
    expect(classificarErro('23514', 'new row violates check constraint')).toBe('conflito')
  })

  it('trata item apagado como conflito, nunca como repetir', () => {
    // Repetir para sempre um erro que nunca vai passar e como uma venda some.
    expect(classificarErro('23503', 'violates foreign key constraint')).toBe('conflito')
    expect(classificarErro('P0001', 'item de estoque nao encontrado')).toBe('conflito')
  })

  it('na duvida, conflito — nunca descarta', () => {
    expect(classificarErro('42883', 'function does not exist')).toBe('conflito')
  })
})

describe('ordenarParaEnvio', () => {
  it('envia da mais antiga para a mais nova', () => {
    const nova = venda({ id: 'b', criadoEm: '2026-08-17T19:00:00.000Z' })
    const velha = venda({ id: 'a', criadoEm: '2026-08-17T17:00:00.000Z' })
    expect(ordenarParaEnvio([nova, velha]).map((v) => v.id)).toEqual(['a', 'b'])
  })

  it('a ordem importa: duas vendas da mesma peca tem que baixar na ordem certa', () => {
    const v1 = venda({ id: 'a', criadoEm: '2026-08-17T10:00:00.000Z' })
    const v2 = venda({ id: 'b', criadoEm: '2026-08-17T10:00:01.000Z' })
    const v3 = venda({ id: 'c', criadoEm: '2026-08-17T09:59:00.000Z' })
    expect(ordenarParaEnvio([v2, v1, v3]).map((v) => v.id)).toEqual(['c', 'a', 'b'])
  })

  it('nao altera o array recebido', () => {
    const entrada = [venda({ id: 'b', criadoEm: '2026-08-17T19:00:00.000Z' }), venda({ id: 'a' })]
    const copia = [...entrada]
    ordenarParaEnvio(entrada)
    expect(entrada).toEqual(copia)
  })
})

describe('deveDesistir', () => {
  it('para de tentar sozinho depois de 10 tentativas', () => {
    expect(deveDesistir(venda({ tentativas: 9 }))).toBe(false)
    expect(deveDesistir(venda({ tentativas: 10 }))).toBe(true)
  })

  it('desistir e parar de tentar automatico — a venda continua na fila, visivel', () => {
    // Este teste existe para travar a semantica: `deveDesistir` nunca significa apagar.
    const v = venda({ tentativas: 50 })
    expect(deveDesistir(v)).toBe(true)
    expect(v.itens).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/unit/offline/fila.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/offline/fila"`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/lib/offline/fila.ts
//
// As decisoes da fila de envio, separadas do IndexedDB e da rede para poderem
// ser testadas sozinhas. E aqui que um erro custa uma venda de verdade.

import type { Pagamento } from '@/lib/pagamentos'

export type ItemFila = {
  itemId: string
  quantidade: number
  precoUnitario: number
  descontoUnitario: number
}

export type VendaNaFila = {
  /** Gerado no celular, na hora da venda. E a chave de idempotencia. */
  id: string
  /** Hora real da venda em ISO, nao a hora do envio. */
  criadoEm: string
  itens: ItemFila[]
  pagamentos: Pagamento[]
  tentativas: number
  ultimoErro: string | null
}

export type Desfecho = 'repetir' | 'conflito' | 'ja_existe'

/** Depois disto o app para de tentar sozinho e pede olho humano. */
export const MAX_TENTATIVAS = 10

const CODIGOS_TRANSITORIOS = new Set([
  '503', '504', '408', '429',
  'PGRST301',  // JWT expirado — o refresh resolve quando a rede voltar
])

export function classificarErro(codigo: string | undefined, mensagem: string): Desfecho {
  const texto = mensagem.toLowerCase()

  // A venda ja esta gravada: a primeira tentativa chegou e a resposta se perdeu.
  // Isto e sucesso, nao erro — e exatamente o que o id gerado no celular compra.
  if (codigo === '23505') return 'ja_existe'

  if (
    texto.includes('failed to fetch') ||
    texto.includes('networkerror') ||
    texto.includes('network request failed') ||
    texto.includes('load failed') ||
    texto.includes('timeout')
  ) {
    return 'repetir'
  }

  if (codigo && CODIGOS_TRANSITORIOS.has(codigo)) return 'repetir'

  // Todo o resto — estoque insuficiente, item apagado, RPC que sumiu — nao
  // melhora sozinho. Repetir para sempre seria a venda desaparecer em silencio;
  // vai para a tela de pendencias, onde uma pessoa decide.
  return 'conflito'
}

/**
 * Da mais antiga para a mais nova. Duas vendas da mesma peca precisam baixar o
 * estoque na ordem em que aconteceram, senao a segunda pode falhar por um saldo
 * que a primeira ainda nao consumiu.
 */
export function ordenarParaEnvio(fila: VendaNaFila[]): VendaNaFila[] {
  return [...fila].sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
}

/** true = parar de tentar automatico. NUNCA significa apagar a venda. */
export function deveDesistir(venda: VendaNaFila): boolean {
  return venda.tentativas >= MAX_TENTATIVAS
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/unit/offline/fila.test.ts`
Expected: PASS — 12 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/offline/fila.ts tests/unit/offline/fila.test.ts
git commit -m "feat: decisoes da fila de envio offline"
```

---

### Task 2: IndexedDB store

**Files:**
- Create: `src/lib/offline/deposito.ts`

**Interfaces:**
- Consumes: `VendaNaFila` from `@/lib/offline/fila` (Task 1).
- Produces:
  - `type LinhaCatalogo = { id: string; marca: string; tipo: string; tamanho: string | null; preco: number; saldo: number }`
  - `type ClienteLocal = { id: string; nome: string; telefone: string | null; saldo: number }`
  - `salvarCatalogo(linhas: LinhaCatalogo[], clientes: ClienteLocal[]): Promise<void>`
  - `lerCatalogo(): Promise<LinhaCatalogo[]>`
  - `lerClientes(): Promise<ClienteLocal[]>`
  - `baixarSaldoLocal(itemId: string, quantidade: number): Promise<void>`
  - `enfileirar(venda: VendaNaFila): Promise<void>`
  - `lerFila(): Promise<VendaNaFila[]>`
  - `atualizarNaFila(venda: VendaNaFila): Promise<void>`
  - `removerDaFila(id: string): Promise<void>`
  - `contarFila(): Promise<number>`

- [ ] **Step 1: Write the implementation**

```typescript
// src/lib/offline/deposito.ts
//
// IndexedDB cru, sem biblioteca: sao ~5 operacoes e uma dependencia nova nao se
// paga. Este arquivo e so I/O — toda decisao mora em fila.ts, que tem teste.

import type { VendaNaFila } from '@/lib/offline/fila'

const BANCO = 'vitrine-offline'
const VERSAO = 1
const CATALOGO = 'catalogo'
const CLIENTES = 'clientes'
const FILA = 'fila'

export type LinhaCatalogo = {
  id: string
  marca: string
  tipo: string
  tamanho: string | null
  preco: number
  saldo: number
}

export type ClienteLocal = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BANCO, VERSAO)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(CATALOGO)) db.createObjectStore(CATALOGO, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(CLIENTES)) db.createObjectStore(CLIENTES, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(FILA)) db.createObjectStore(FILA, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function transacao<T>(
  loja: string,
  modo: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return abrir().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(loja, modo)
        const req = fn(tx.objectStore(loja))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
        tx.oncomplete = () => db.close()
      }),
  )
}

async function trocarTudo(loja: string, linhas: { id: string }[]): Promise<void> {
  const db = await abrir()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(loja, 'readwrite')
    const store = tx.objectStore(loja)
    store.clear()
    for (const l of linhas) store.put(l)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  })
}

/** Substitui o retrato inteiro. Chamado sempre que houver internet. */
export async function salvarCatalogo(linhas: LinhaCatalogo[], clientes: ClienteLocal[]): Promise<void> {
  await trocarTudo(CATALOGO, linhas)
  await trocarTudo(CLIENTES, clientes)
}

export function lerCatalogo(): Promise<LinhaCatalogo[]> {
  return transacao<LinhaCatalogo[]>(CATALOGO, 'readonly', (s) => s.getAll() as IDBRequest<LinhaCatalogo[]>)
}

export function lerClientes(): Promise<ClienteLocal[]> {
  return transacao<ClienteLocal[]>(CLIENTES, 'readonly', (s) => s.getAll() as IDBRequest<ClienteLocal[]>)
}

/**
 * Baixa o saldo do retrato local logo apos a venda offline. Sem isto, vender
 * duas vezes a mesma ultima peca offline pareceria possivel na tela.
 */
export async function baixarSaldoLocal(itemId: string, quantidade: number): Promise<void> {
  const db = await abrir()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CATALOGO, 'readwrite')
    const store = tx.objectStore(CATALOGO)
    const req = store.get(itemId)
    req.onsuccess = () => {
      const linha = req.result as LinhaCatalogo | undefined
      if (linha) store.put({ ...linha, saldo: linha.saldo - quantidade })
    }
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  })
}

export async function enfileirar(venda: VendaNaFila): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.put(venda))
}

export function lerFila(): Promise<VendaNaFila[]> {
  return transacao<VendaNaFila[]>(FILA, 'readonly', (s) => s.getAll() as IDBRequest<VendaNaFila[]>)
}

export async function atualizarNaFila(venda: VendaNaFila): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.put(venda))
}

export async function removerDaFila(id: string): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.delete(id))
}

export function contarFila(): Promise<number> {
  return transacao<number>(FILA, 'readonly', (s) => s.count())
}
```

- [ ] **Step 2: Verify it type-checks**

Run: `npx tsc --noEmit`
Expected: no errors. `lib.dom` already provides the IndexedDB types; no `@types` package is needed.

- [ ] **Step 3: Commit**

```bash
git add src/lib/offline/deposito.ts
git commit -m "feat: deposito local em IndexedDB para catalogo e fila"
```

---

### Task 3: Move the non-negative rule into the RPC

**Files:**
- Create: `supabase/migrations/<ts>_venda_offline.sql` (generate with `npx supabase migration new venda_offline`)
- Create: `tests/integracao/offline.test.ts`

**Interfaces:**
- Consumes: `registrar_venda(jsonb, jsonb)` from Phase 5, Task 4.
- Produces: `registrar_venda(p_itens jsonb, p_pagamentos jsonb, p_venda_id uuid default null, p_criado_em timestamptz default null, p_origem text default 'online') returns uuid`, and view `public.vw_estoque_negativo`.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/integracao/offline.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, criarItemDeTeste, novoRegistro, limparRegistro,
  type RegistroDeTeste,
} from './setup'

let supabase: SupabaseClient
let registro: RegistroDeTeste

beforeAll(async () => {
  supabase = await clienteAutenticado()
  registro = novoRegistro()
})

afterAll(async () => {
  await limparRegistro(supabase, registro)
})

async function itemComSaldo(preco: number, saldo: number) {
  const { itemId } = await criarItemDeTeste(supabase, registro, preco)
  if (saldo > 0) {
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: saldo, p_tipo: 'entrada_manual',
    })
  }
  return itemId
}

const umItem = (itemId: string, preco: number) => [
  { item_id: itemId, quantidade: 1, preco_unitario: preco, desconto_unitario: 0 },
]

describe('venda online — a regra de saldo nao mudou', () => {
  it('continua recusando venda sem estoque', async () => {
    const itemId = await itemComSaldo(100, 0)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('estoque insuficiente')
  })

  it('nao deixa o saldo negativo pelo caminho normal', async () => {
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 200 }],
    })
    const { data } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(data!.saldo).toBe(1)
  })
})

describe('venda offline', () => {
  it('grava com o id gerado no celular', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()

    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId,
      p_criado_em: '2026-08-17T21:00:00Z',
      p_origem: 'offline',
    })
    expect(error).toBeNull()
    expect(data).toBe(meuId)
  })

  it('guarda a hora da venda, nao a hora do envio', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()
    const quandoVendeu = '2026-08-16T14:32:00Z'

    await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId, p_criado_em: quandoVendeu, p_origem: 'offline',
    })

    const { data } = await supabase.from('vendas').select('criado_em').eq('id', meuId).single()
    expect(new Date(data!.criado_em as string).toISOString()).toBe(new Date(quandoVendeu).toISOString())
  })

  it('reenviar a mesma venda nao duplica nem baixa o estoque de novo', async () => {
    const itemId = await itemComSaldo(100, 5)
    const meuId = crypto.randomUUID()
    const args = {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: meuId, p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    }

    await supabase.rpc('registrar_venda', args)
    const { data: repetida, error } = await supabase.rpc('registrar_venda', args)

    expect(error).toBeNull()
    expect(repetida).toBe(meuId)

    const { data: item } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(4) // baixou uma vez so

    const { count } = await supabase
      .from('venda_itens').select('*', { count: 'exact', head: true }).eq('venda_id', meuId)
    expect(count).toBe(1)
  })

  it('aceita venda que passa do estoque e deixa o saldo negativo', async () => {
    // A peca ja saiu da loja e o dinheiro entrou. O banco recusar nao desfaz isso.
    const itemId = await itemComSaldo(100, 1)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })
    expect(error).toBeNull()

    const { data } = await supabase.from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(data!.saldo).toBe(-2)
  })

  it('o razao continua fechando mesmo com saldo negativo', async () => {
    // A venda offline pode carregar um criado_em retroativo (a hora real da
    // venda), que fica mais antigo que movimentos gravados depois dela em
    // ordem de execucao. Por isso a invariante nao pode depender de ordenar
    // por criado_em — soma de TODOS os deltas contra o saldo atual do item
    // vale sempre, porque cada delta foi aplicado atomicamente na sua vez.
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    const { data: movs } = await supabase
      .from('movimentos_estoque').select('quantidade').eq('item_id', itemId)

    const soma = (movs ?? []).reduce((a, m) => a + Number(m.quantidade), 0)
    expect(item!.saldo).toBe(soma)
    expect(item!.saldo).toBe(-2)
  })

  it('a peca de saldo negativo aparece na lista de conferir', async () => {
    const itemId = await itemComSaldo(100, 1)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 3, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 300 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'offline',
    })

    const { data } = await supabase
      .from('vw_estoque_negativo').select('item_id, saldo').eq('item_id', itemId).single()
    expect(Number(data!.saldo)).toBe(-2)
  })

  it('recusa origem desconhecida — ninguem burla o saldo escrevendo qualquer coisa', async () => {
    const itemId = await itemComSaldo(100, 0)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: umItem(itemId, 100),
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
      p_venda_id: crypto.randomUUID(), p_criado_em: '2026-08-17T21:00:00Z', p_origem: 'sei_la',
    })
    expect(error).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:db -- tests/integracao/offline.test.ts`
Expected: FAIL — the offline tests error because `registrar_venda` has no `p_venda_id` parameter, and the two online tests fail because the current message is the raw check-constraint text, not `estoque insuficiente`.

- [ ] **Step 3: Write the migration**

```sql
-- A venda offline nao pode ser descartada: a peca saiu da loja e o dinheiro
-- entrou. Com `check (saldo >= 0)` na tabela, um retrato desatualizado faria a
-- transacao inteira abortar e a venda sumir.
--
-- A regra sai da tabela e entra na RPC, que a aplica igual no caminho normal e
-- so a dispensa quando o chamador declara p_origem = 'offline'.
alter table public.itens_estoque drop constraint itens_estoque_saldo_check;

drop function if exists public.registrar_venda(jsonb, jsonb);

create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb,
  p_venda_id    uuid        default null,
  p_criado_em   timestamptz default null,
  p_origem      text        default 'online'
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_venda_id   uuid;
  v_usuario    uuid := auth.uid();
  v_item       jsonb;
  v_pag        jsonb;
  v_item_id    uuid;
  v_qtd        integer;
  v_preco      numeric(10,2);
  v_desconto   numeric(10,2);
  v_saldo      integer;
  v_custo      numeric(10,3);
  v_bruto      numeric(10,2) := 0;
  v_desc_tot   numeric(10,2) := 0;
  v_liquido    numeric(10,2);
  v_soma_pag   numeric(10,2) := 0;
  v_n_fiado    integer := 0;
  v_forma      text;
  v_valor      numeric(10,2);
  v_cliente    uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_origem not in ('online', 'offline') then
    raise exception 'origem invalida: %', p_origem;
  end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;
  if jsonb_array_length(p_pagamentos) = 0 then raise exception 'venda sem forma de pagamento'; end if;

  -- Idempotencia: o celular gera o id, entao reenviar a mesma venda depois de
  -- uma resposta perdida nao pode gravar duas vezes. Devolve o id e sai.
  if p_venda_id is not null then
    perform 1 from vendas where id = p_venda_id;
    if found then return p_venda_id; end if;
  end if;

  insert into vendas (id, usuario_id, criado_em)
  values (
    coalesce(p_venda_id, gen_random_uuid()),
    v_usuario,
    coalesce(p_criado_em, now())   -- a hora da VENDA, nao a do envio
  )
  returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then raise exception 'item de estoque nao encontrado: %', v_item_id; end if;

    -- A regra que era CHECK de tabela. No caminho normal barra igual a antes;
    -- na venda offline deixa passar, porque a venda ja aconteceu de verdade e
    -- saldo negativo e a informacao correta: a contagem esta errada.
    if v_saldo < 0 and p_origem = 'online' then
      raise exception 'estoque insuficiente para o item %', v_item_id;
    end if;

    insert into venda_itens
      (venda_id, item_id, quantidade, preco_unitario, desconto_unitario, custo_unitario)
    values
      (v_venda_id, v_item_id, v_qtd, v_preco, v_desconto, v_custo);

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id, criado_em)
    values
      (v_item_id, 'venda', -v_qtd, v_saldo, v_usuario, v_venda_id, coalesce(p_criado_em, now()));

    v_bruto    := v_bruto + (v_preco * v_qtd);
    v_desc_tot := v_desc_tot + (v_desconto * v_qtd);
  end loop;

  v_liquido := v_bruto - v_desc_tot;

  for v_pag in select * from jsonb_array_elements(p_pagamentos) loop
    v_forma   := v_pag->>'forma';
    v_valor   := (v_pag->>'valor')::numeric;
    v_cliente := nullif(v_pag->>'cliente_id', '')::uuid;

    if v_valor is null or v_valor <= 0 then
      raise exception 'pagamento com valor invalido: %', v_valor;
    end if;
    if v_forma = 'fiado' then
      if v_cliente is null then raise exception 'fiado sem cliente'; end if;
      v_n_fiado := v_n_fiado + 1;
    elsif v_cliente is not null then
      raise exception 'so o fiado tem cliente';
    end if;

    insert into venda_pagamentos (venda_id, forma, valor, cliente_id)
    values (v_venda_id, v_forma, v_valor, v_cliente);

    v_soma_pag := v_soma_pag + v_valor;
  end loop;

  if v_n_fiado > 1 then raise exception 'uma venda so pode ter um fiado'; end if;

  if v_soma_pag <> v_liquido then
    raise exception 'pagamento nao fecha: soma % para um total de %', v_soma_pag, v_liquido;
  end if;

  update vendas
     set total_bruto = v_bruto, desconto_total = v_desc_tot, total_liquido = v_liquido
   where id = v_venda_id;

  return v_venda_id;
end $$;

revoke execute on function public.registrar_venda(jsonb, jsonb, uuid, timestamptz, text) from public, anon;
grant  execute on function public.registrar_venda(jsonb, jsonb, uuid, timestamptz, text) to authenticated, service_role;

-- Saldo negativo nao e defeito escondido: e o sistema dizendo "va contar a
-- arara". Esta view e o que leva isso para a tela em vez de deixar enterrado.
create or replace view public.vw_estoque_negativo
with (security_invoker = true) as
select
  i.id       as item_id,
  m.nome     as marca,
  t.nome     as tipo,
  i.tamanho,
  i.saldo,
  i.atualizado_em
from public.itens_estoque i
join public.marcas m     on m.id = i.marca_id
join public.tipos_peca t on t.id = i.tipo_id
where i.saldo < 0;

revoke select on public.vw_estoque_negativo from anon;
```

- [ ] **Step 4: Apply and run**

Run: `npm run db:push && npm run test:db -- tests/integracao/offline.test.ts`
Expected: PASS — 9 tests.

- [ ] **Step 5: Confirm nothing else regressed**

Run: `npm run test:db`
Expected: every suite passes. `tests/integracao/vendas.test.ts` asserts on the insufficient-stock path — if it matched the old check-constraint text, update the assertion to `estoque insuficiente` and re-run.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/*_venda_offline.sql tests/integracao/offline.test.ts
git commit -m "feat: venda offline idempotente com hora propria"
```

---

### Task 4: App-shell service worker

Phase 4 shipped `public/sw.js` as a deliberate no-op with a comment saying offline was ruled out. That comment is now wrong and the file is replaced.

**Files:**
- Modify: `public/sw.js` (full replacement)

**Interfaces:**
- Consumes: nothing.
- Produces: a service worker that serves the app shell offline and **never** serves a cached API response.

- [ ] **Step 1: Replace the file**

```javascript
// public/sw.js
//
// Guarda a CASCA do app (HTML, JS, CSS) para ele abrir com o wi-fi caido.
// Dados nunca sao guardados aqui: estoque e venda moram no IndexedDB, que o
// app controla. Um saldo velho vindo de cache HTTP seria invisivel e mentiroso.
const CACHE = 'vitrine-casca-v1'
const ESSENCIAL = ['/', '/manifest.webmanifest', '/icone-192.png', '/icone-512.png']

self.addEventListener('install', (event) => {
  // Cada URL por conta propria, nao addAll: addAll falha tudo-ou-nada, entao
  // uma unica entrada quebrada (uma pagina que ainda nao existe, um icone
  // renomeado) derrubaria a instalacao inteira do service worker. Descoberto
  // na pratica: `/` redirecionava para `/login`, que ainda nao existe (o
  // frontend nao foi construido), e isso sozinho fazia addAll() abortar tudo.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        Promise.all(
          ESSENCIAL.map((url) =>
            fetch(url)
              .then((resp) => (resp.ok ? c.put(url, resp) : null))
              .catch(() => null),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)

  // Supabase e as rotas de API NUNCA passam pelo cache. Servir uma resposta
  // velha aqui seria o app mostrar estoque que nao existe mais.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  // Navegacao: rede primeiro (para pegar deploy novo), cache como rede de
  // seguranca. E o que faz o app abrir em vez de mostrar o dinossauro.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          const copia = resp.clone()
          caches.open(CACHE).then((c) => c.put(req, copia))
          return resp
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('/'))),
    )
    return
  }

  // Build do Next tem hash no nome: mesmo URL = mesmo conteudo, para sempre.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then(
        (cacheado) =>
          cacheado ||
          fetch(req).then((resp) => {
            const copia = resp.clone()
            caches.open(CACHE).then((c) => c.put(req, copia))
            return resp
          }),
      ),
    )
  }
})
```

- [ ] **Step 2: Verify the shell loads offline**

Run `npm run build && npm start`, open `http://localhost:3000` in Chrome, then in DevTools → Application → Service Workers confirm it is activated. Switch DevTools → Network to "Offline" and reload.
Expected: the app renders its shell instead of the browser's offline page. Data areas will be empty — that is Task 5's job, not this one.

- [ ] **Step 3: Verify data is never cached**

With DevTools → Network → Offline still on, open Application → Cache Storage → `vitrine-casca-v1`.
Expected: only HTML, `/_next/static/...`, the manifest and the icons. **No** `supabase.co` entry, **no** `/api/` entry. If either appears, the origin check in the fetch handler is wrong and must be fixed before continuing.

- [ ] **Step 4a: Fix the auth middleware matcher — a real blocker found during execution**

`middleware.ts`'s matcher excludes `.svg/.png/.jpg/.jpeg/.gif/.webp` but not `.js` or `.webmanifest`. That means an unauthenticated request for `/sw.js` or `/manifest.webmanifest` gets a `307` redirect to `/login` instead of the file — `navigator.serviceWorker.register('/sw.js')` then registers a redirect response, not the worker, and fails silently (the registration script swallows the error with `.catch(() => {})`). This blocks installability for anyone who hasn't logged in yet, which includes the very first visit. Fix `middleware.ts`:

```typescript
export const config = {
  // sw.js e manifest.webmanifest ficam de fora: precisam ser buscaveis sem
  // sessao, senao o navegador nunca consegue registrar o service worker antes
  // do primeiro login — a instalacao do app trava num redirect para /login.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw\.js|manifest\.webmanifest|.*\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
```

Verify: `curl -i http://localhost:3000/sw.js` and `curl -i http://localhost:3000/manifest.webmanifest` against a fresh, logged-out session both return `200`, not `307`.

- [ ] **Step 4: Commit**

```bash
git add public/sw.js middleware.ts
git commit -m "feat: service worker guarda a casca do app"
```

---

### Task 5: Snapshot the catalogue and sell from the browser

**Files:**
- Create: `src/lib/offline/sincronizar.ts`

**Interfaces:**
- Consumes: `criarClienteBrowser` from `@/lib/supabase/client`; everything from `@/lib/offline/deposito` (Task 2) and `@/lib/offline/fila` (Task 1); `validarRateio` from `@/lib/pagamentos`.
- Produces:
  - `atualizarRetrato(): Promise<void>`
  - `venderAgora(itens: ItemFila[], pagamentos: Pagamento[]): Promise<{ id: string; enviada: boolean; erro?: string }>`

- [ ] **Step 1: Write the implementation**

```typescript
// src/lib/offline/sincronizar.ts
//
// A venda passa a ser gravada pelo NAVEGADOR, nao por Server Action. Server
// Action e um POST ao servidor: offline ela so falha. A RPC ja e
// `security invoker` com grant para `authenticated`, entao o navegador chama
// direto com o token do funcionario e a RLS continua valendo — nenhuma
// permissao nova foi aberta no banco.

import { criarClienteBrowser } from '@/lib/supabase/client'
import { validarRateio, type Pagamento } from '@/lib/pagamentos'
import {
  salvarCatalogo, baixarSaldoLocal, enfileirar, lerFila,
  atualizarNaFila, removerDaFila,
  type LinhaCatalogo, type ClienteLocal,
} from '@/lib/offline/deposito'
import {
  classificarErro, ordenarParaEnvio, deveDesistir,
  type ItemFila, type VendaNaFila,
} from '@/lib/offline/fila'

/** Refaz o retrato local. Chamar ao abrir o app e depois de cada sincronizacao. */
export async function atualizarRetrato(): Promise<void> {
  const supabase = criarClienteBrowser()

  const [estoque, clientes] = await Promise.all([
    supabase
      .from('itens_estoque')
      .select('id, tamanho, preco_venda, saldo, marcas(nome), tipos_peca(nome)')
      .eq('ativo', true),
    supabase.from('vw_saldo_cliente').select('id, nome, telefone, saldo'),
  ])

  if (estoque.error || clientes.error) {
    // Sem internet nao e erro: o retrato antigo continua servindo.
    console.warn('atualizarRetrato:', estoque.error?.message ?? clientes.error?.message)
    return
  }

  type ItemBruto = {
    id: string; tamanho: string | null; preco_venda: number; saldo: number
    marcas: { nome: string }; tipos_peca: { nome: string }
  }

  const linhas: LinhaCatalogo[] = ((estoque.data ?? []) as unknown as ItemBruto[]).map((i) => ({
    id: i.id,
    marca: i.marcas.nome,
    tipo: i.tipos_peca.nome,
    tamanho: i.tamanho,
    preco: Number(i.preco_venda),
    saldo: Number(i.saldo),
  }))

  const pessoas: ClienteLocal[] = (clientes.data ?? []).map((c) => ({
    id: c.id as string,
    nome: c.nome as string,
    telefone: (c.telefone as string | null) ?? null,
    saldo: Number(c.saldo),
  }))

  await salvarCatalogo(linhas, pessoas)
}

async function enviar(venda: VendaNaFila): Promise<'ok' | 'repetir' | 'conflito'> {
  const supabase = criarClienteBrowser()

  const { error } = await supabase.rpc('registrar_venda', {
    p_itens: venda.itens.map((i) => ({
      item_id: i.itemId,
      quantidade: i.quantidade,
      preco_unitario: i.precoUnitario,
      desconto_unitario: i.descontoUnitario,
    })),
    p_pagamentos: venda.pagamentos.map((p) => ({
      forma: p.forma, valor: p.valor, cliente_id: p.clienteId ?? null,
    })),
    p_venda_id: venda.id,
    p_criado_em: venda.criadoEm,
    p_origem: 'offline',
  })

  if (!error) return 'ok'

  const desfecho = classificarErro(error.code, error.message)
  // 'ja_existe' significa que a primeira tentativa chegou e a resposta se
  // perdeu. Do ponto de vista da loja, a venda esta gravada: e sucesso.
  if (desfecho === 'ja_existe') return 'ok'
  return desfecho
}

/**
 * Tenta subir tudo que esta na fila, da venda mais antiga para a mais nova.
 * Devolve quantas continuam pendentes.
 */
export async function sincronizarFila(): Promise<number> {
  const fila = ordenarParaEnvio(await lerFila())
  let pendentes = 0

  for (const venda of fila) {
    if (deveDesistir(venda)) { pendentes++; continue }

    const resultado = await enviar(venda)

    if (resultado === 'ok') {
      await removerDaFila(venda.id)
      continue
    }

    // Nem 'repetir' nem 'conflito' apagam a venda. A peca saiu da loja; o
    // registro so sai da fila quando o banco confirmar que recebeu.
    await atualizarNaFila({
      ...venda,
      tentativas: venda.tentativas + 1,
      ultimoErro: resultado === 'conflito' ? 'conflito' : 'sem conexão',
    })
    pendentes++

    // Ordem importa: se a mais antiga nao subiu, parar aqui evita baixar o
    // estoque de uma venda posterior antes da anterior.
    if (resultado === 'repetir') break
  }

  return pendentes
}

/**
 * Registra a venda. Tenta o banco primeiro; se a rede falhar, guarda na fila e
 * devolve `enviada: false` — a tela mostra o contador de pendentes.
 */
export async function venderAgora(
  itens: ItemFila[],
  pagamentos: Pagamento[],
): Promise<{ id: string; enviada: boolean; erro?: string }> {
  const totalLiquido = itens.reduce(
    (acc, i) => acc + (i.precoUnitario - i.descontoUnitario) * i.quantidade, 0,
  )
  const rateio = validarRateio(totalLiquido, pagamentos)
  if (!rateio.ok) return { id: '', enviada: false, erro: rateio.erro }

  const venda: VendaNaFila = {
    id: crypto.randomUUID(),
    criadoEm: new Date().toISOString(),
    itens,
    pagamentos,
    tentativas: 0,
    ultimoErro: null,
  }

  // Baixa o retrato local ANTES de tentar a rede: se a proxima venda for da
  // mesma peca, o saldo na tela ja tem que estar certo, online ou offline.
  for (const i of itens) await baixarSaldoLocal(i.itemId, i.quantidade)

  // A fila recebe a venda primeiro. Se o navegador morrer no meio do envio, a
  // venda sobrevive; a alternativa perderia a venda exatamente no pior momento.
  await enfileirar(venda)

  const resultado = await enviar(venda)
  if (resultado === 'ok') {
    await removerDaFila(venda.id)
    return { id: venda.id, enviada: true }
  }

  await atualizarNaFila({ ...venda, tentativas: 1, ultimoErro: resultado })
  return { id: venda.id, enviada: false }
}
```

- [ ] **Step 2: Verify it type-checks and builds**

Run: `npx tsc --noEmit && npm run build`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/lib/offline/sincronizar.ts
git commit -m "feat: venda pelo navegador com fila local"
```

---

### Task 6: Wire the sync triggers

**Files:**
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Consumes: `atualizarRetrato`, `sincronizarFila` from `@/lib/offline/sincronizar` (Task 5).
- Produces: `<SincronizadorOffline />` — a client component that refreshes the snapshot and drains the queue.

- [ ] **Step 1: Create the component**

```tsx
// src/app/sincronizador.tsx
'use client'

import { useEffect, useState } from 'react'
import { atualizarRetrato, sincronizarFila } from '@/lib/offline/sincronizar'
import { contarFila } from '@/lib/offline/deposito'

export function SincronizadorOffline() {
  const [pendentes, setPendentes] = useState(0)
  // Sempre comeca true no servidor E no cliente — evita mismatch de hidratacao.
  // Node 24 expoe um `navigator` global proprio (sem `.onLine`), entao ler
  // `navigator.onLine` durante a renderizacao no servidor daria `undefined`
  // (falso) ali e o valor real (verdadeiro) so no cliente — dois HTMLs
  // diferentes. A correcao roda depois do mount, dentro de uma microtask.
  const [online, setOnline] = useState(true)

  useEffect(() => {
    let vivo = true

    // Registra o service worker aqui, nao como <script> bruto no layout:
    // React 19 sinaliza tag <script> renderizada via JSX como ambigua sobre
    // quando executa, e este componente ja e o lugar de todo bootstrap offline.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }

    async function rodar() {
      if (!vivo) return
      const restantes = await sincronizarFila()
      if (!vivo) return
      setPendentes(restantes)
      if (restantes === 0) await atualizarRetrato()
    }

    async function contar() {
      if (vivo) setPendentes(await contarFila())
    }

    queueMicrotask(() => { if (vivo) setOnline(navigator.onLine) })
    contar()
    rodar()

    const aoVoltar = () => { setOnline(true); rodar() }
    const aoCair = () => setOnline(false)
    window.addEventListener('online', aoVoltar)
    window.addEventListener('offline', aoCair)

    // navigator.onLine mente: diz "online" no wi-fi da loja mesmo sem internet
    // de verdade. A tentativa periodica e o que realmente descobre.
    const relogio = setInterval(rodar, 30_000)

    return () => {
      vivo = false
      window.removeEventListener('online', aoVoltar)
      window.removeEventListener('offline', aoCair)
      clearInterval(relogio)
    }
  }, [])

  if (pendentes === 0 && online) return null

  return (
    <div role="status" className="tarja-offline">
      {pendentes > 0
        ? `${pendentes} ${pendentes === 1 ? 'venda espera' : 'vendas esperam'} para subir — não feche o app`
        : 'Sem internet — a venda continua funcionando'}
    </div>
  )
}
```

- [ ] **Step 2: Mount it in the layout**

In `src/app/layout.tsx`, import the component and render it just inside `<body>`, before `{children}`:

```tsx
import { SincronizadorOffline } from './sincronizador'

// ...dentro de <body>:
        <SincronizadorOffline />
        {children}
```

O registro do service worker mora DENTRO de `SincronizadorOffline` (no mesmo `useEffect`), nao como `<script dangerouslySetInnerHTML>` solto no layout — React 19 sinaliza `<script>` renderizado via JSX como ambiguo sobre quando executa, e o componente ja e o lugar certo de todo bootstrap offline.

- [ ] **Step 3: Verify the build**

Run: `npx tsc --noEmit && npm run build`
Expected: `Compiled successfully`.

- [ ] **Step 4: Commit**

```bash
git add src/app/sincronizador.tsx src/app/layout.tsx
git commit -m "feat: sincronizacao automatica e contador de pendentes"
```

---

### Task 7: Full-run verification

**Files:**
- Modify: none — this task only runs and inspects.

**Interfaces:**
- Consumes: everything from Tasks 1–6.
- Produces: a verified offline sale path.

- [ ] **Step 1: Run every test**

Run: `npm test && npm run test:db`
Expected: all pass. Unit count grows by 12 (Task 1); integration by 9 (Task 3).

- [ ] **Step 2: The real offline rehearsal**

This is the check that matters; the automated tests cannot cover the browser half.

1. `npm run build && npm start`, open the app in Chrome, let it load fully (snapshot is written).
2. DevTools → Network → **Offline**.
3. Make a sale. Expected: it completes, and the banner shows "1 venda espera para subir".
4. Application → IndexedDB → `vitrine-offline` → `fila`. Expected: one record with a `uuid` `id` and a `criadoEm` matching the wall clock **now**.
5. **Close the tab entirely.** Reopen it, still offline. Expected: the app loads (shell from cache) and the banner still shows 1 pending — the sale survived.
6. Network → **Online**. Within 30 seconds, expected: the banner disappears and the queue empties.
7. Check the sale in the database:

```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
(async()=>{
  await s.auth.signInWithPassword({email:process.env.TESTE_EMAIL,password:process.env.TESTE_SENHA});
  const {data}=await s.from('vendas').select('id, criado_em, total_liquido').order('criado_em',{ascending:false}).limit(1);
  console.log(JSON.stringify(data,null,2));
})();
"
```
Expected: `criado_em` is the time the sale was **made offline**, not the time it uploaded. If it shows the upload time, `p_criado_em` is not reaching the RPC — fix before continuing.

- [ ] **Step 3: The duplicate rehearsal**

Repeat Step 2 up to point 5, then — before going back online — reload the page twice. Go online.
Expected: exactly **one** sale in the database. Two would mean the idempotency check is not working; stop and fix Task 3.

- [ ] **Step 4: Check for negative balances left by the rehearsal**

Run:
```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
(async()=>{
  await s.auth.signInWithPassword({email:process.env.TESTE_EMAIL,password:process.env.TESTE_SENHA});
  const {data}=await s.from('vw_estoque_negativo').select('marca, tipo, tamanho, saldo');
  console.log('pecas com saldo negativo:', (data??[]).length);
  console.log(JSON.stringify(data,null,2));
})();
"
```
Expected: `0` in a clean run. Anything listed is either a rehearsal leftover to correct with `ajustar_saldo`, or a real finding.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: verificacao completa da venda offline"
```

---

### Task 8: Replace emoji glyphs with SVG icons in the prototype

The prototype (`https://claude.ai/code/artifact/b916a92d-1cb8-45f6-9112-91ebc347bac5`) still uses emoji for the bottom-nav icons (`🛒` cart, `📦` package, `📋` clipboard, `📊` bar chart), plus a search glyph, a document glyph, a checkmark and a signal-off symbol — 8 symbols, 32 occurrences, all inside `.doca .item .glifo`. Emoji render inconsistently across phones (a different glyph shape per OS/font, no way to inherit the gold accent colour) — a stroke-based SVG fixes both. This is a design task, not a code task: there is no logic to unit-test, so the steps below are concrete edits and a visual check instead of the TDD cycle used elsewhere in this plan.

**Files:**
- Modify: the prototype HTML (scratchpad path from the session that built it; find it via `Glob` for `prototipo.html` under the Claude scratchpad root, or ask the owner for the current path if it moved).

**Interfaces:**
- Consumes: nothing — this is presentation only.
- Produces: `.glifo` becomes an inline `<svg>` instead of an emoji character; `.doca .item.ativo .glifo` inherits `currentColor` so the active tab turns gold without a separate asset.

- [ ] **Step 1: Remove the emoji-taming CSS**

`.doca .item .glifo{filter:grayscale(1) opacity(.55)}` exists only to mute emoji's fixed colours. Delete that rule — stroke SVGs take `currentColor` directly and need no filter.

- [ ] **Step 2: Replace each glyph span with inline SVG**

Use a consistent stroke style across all 8: `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"`, sized via a `.glifo svg{width:18px;height:18px}` rule. Replace, one for one:

| Old emoji | New icon | Used in |
|---|---|---|
| `🛒` (shopping trolley) | outline cart | doca — Vender |
| `📦` (package) | outline box | doca — Estoque |
| `📋` (clipboard) | outline clipboard/list | doca — Dia |
| `📊` (bar chart) | three ascending bars | doca — Mais |
| `🔍` (magnifying glass) | outline search | `C1` search field |
| `📄` (page) | outline document | `D1` upload dropzone |
| `✓` (check mark) | stroke checkmark path | `B6` success, `D3`/`D5` confirmations |
| `●` (black circle, "offline") | small filled dot, 6px, no stroke | `F2`/`G2`/`G3` offline badge |

- [ ] **Step 3: Verify no emoji remain and the doca inherits color**

Run a structural check against the saved file (same style used earlier in this session to validate the prototype — count non-ASCII symbol codepoints in the body, confirm zero):

```bash
python -c "
import re, unicodedata
src = open('<path-to-prototipo.html>', encoding='utf-8').read()
body = src[src.index('</style>')+8:]
emoji = [c for c in body if ord(c) > 0x2000 and unicodedata.category(c) == 'So']
print('emoji restantes:', len(emoji))
print('<svg> na doca:', body.count('class=\"doca\"'), 'docas,', re.findall(r'<div class=\"doca\">(.*?)</div>\s*</div>', body, re.S)[0].count('<svg') if 'class=\"doca\"' in body else 0, 'svgs na primeira')
"
```
Expected: `emoji restantes: 0`.

- [ ] **Step 4: Republish and eyeball it**

Republish the artifact to the same URL (redeploys in place) and visually confirm: the active tab's icon picks up the gold accent, inactive tabs are muted grey without the old `grayscale` filter, and no symbol looks clipped at 18px.

- [ ] **Step 5: Commit** *(owner triggers — this file is outside the git repo, in scratchpad; skip if it never gets copied into the repo)*

No commit applies unless the prototype is later moved into the repository under version control.

---

## What this phase deliberately does not do

- **Offline works only for selling.** Stock screens, invoice import, reports and the dashboard still need internet and say so. The failure this feature exists for is a customer at the counter with the wi-fi down — not working a whole day disconnected.
- **No multi-device conflict resolution.** The whole design rests on one person at the counter, which means one writer. Two employees selling offline on two phones at the same time can produce a stock count neither of them can reconcile; if the store ever staffs two people, this plan needs revisiting before that happens.
- **No background sync API.** `navigator.onLine` plus a 30-second retry is enough for wi-fi that drops for minutes. The Background Sync API is Chromium-only and would not help the iPhone at all.
- **No conflict-resolution screen.** A sale that hits `conflito` stays in the queue with its counter visible and stops retrying after 10 attempts. Building a screen to resolve it is worth doing only if it ever actually happens; with one writer it should not.
- **The queue lives on one phone.** If the device is lost or the app uninstalled before syncing, those sales are gone. That is why the pending counter is a hard requirement rather than a nicety, and why `G1` makes installing to the home screen mandatory on iOS — outside the home screen, Safari evicts the data after a few days of disuse.
