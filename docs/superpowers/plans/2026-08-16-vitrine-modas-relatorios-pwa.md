# Vitrine Modas — Reports and PWA Implementation Plan (Phase 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the movement ledger into the numbers the owner actually buys and prices with — what sold, what each brand brought in, what is stuck on the rack — plus a CSV backup and an app that installs on the phone's home screen.

**Architecture:** Reports are SQL views over `vendas`, `venda_itens` and `itens_estoque`, read by Server Components. Nothing is denormalised or cached: at this store's volume a view is instant, and a stale cached figure is worse than a slow honest one. Profit is reported separately from revenue because pieces loaded by physical count carry no cost (spec §6.9), and the report says so rather than inflating the number.

**Tech Stack:** Supabase Postgres views · Next.js Server Components · Next.js `manifest.ts` · a minimal service worker

**Spec:** `docs/superpowers/specs/2026-08-16-vitrine-modas-inventory-design.md` (§7, §4)

**Depends on:** Phases 0–2 (`2026-08-16-vitrine-modas-core.md`). Phase 3 is *not* required — reports work over manually loaded stock, and cost data simply gets richer once invoices flow in.

## Global Constraints

- **Node.js ≥ 20.9.0**, TypeScript ≥ 5.1, Next.js 16, React 19 — unchanged.
- **Money is `numeric`.** Aggregations use `sum(numeric)`, never floats.
- **Reversed sales are excluded from every report.** `vendas.status = 'concluida'` is a filter on every query here; forgetting it once makes the whole month wrong.
- **A partial profit figure must be labelled in the UI**, not only in documentation — spec risk #4.
- **No offline data caching *in this phase*.** The service worker here exists solely to make the app installable. It must never serve stale stock from an HTTP cache — that stays true forever. Offline *selling* was later approved (owner, 2026-08-17) and is built in Phase 6 (`2026-08-18-vitrine-modas-venda-offline.md`), which replaces `public/sw.js` and keeps data in IndexedDB under the app's control, never in the HTTP cache.
- **Never run `git commit` without the owner's explicit request.**

---

## File Structure

```
supabase/migrations/
└── <ts>_relatorios.sql          # views + estoque_minimo setting
src/
├── actions/relatorios.ts        # one function per report
├── app/
│   ├── manifest.ts              # PWA manifest
│   ├── api/exportar/route.ts    # CSV download
│   └── (app)/relatorios/
│       ├── page.tsx             # month + brand + best sellers
│       └── parados/page.tsx     # stale and low stock
└── lib/csv.ts                   # CSV serialisation
public/
├── sw.js                        # minimal service worker
├── icone-192.png
└── icone-512.png
```

---

### Task 1: Report views

**Files:**
- Create: `supabase/migrations/<timestamp>_relatorios.sql`

**Interfaces:**
- Produces views:
  - `public.vw_vendas_mes` — one row per month with revenue, discounts, known cost, profit and how many pieces had no cost
  - `public.vw_receita_marca` — month × brand revenue
  - `public.vw_mais_vendidos` — pieces sold per stock line, last 90 days
  - `public.vw_estoque_parado` — stock with balance and days since last sale
- Adds `configuracoes.estoque_minimo integer not null default 1`

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new relatorios
```

- [ ] **Step 2: Write the views**

```sql
alter table public.configuracoes
  add column if not exists estoque_minimo integer not null default 1;

-- Every view filters status = 'concluida'. A reversed sale must vanish from
-- reporting entirely, otherwise the month never reconciles with the till.

create or replace view public.vw_vendas_mes as
select
  date_trunc('month', v.criado_em)                                   as mes,
  sum(vi.preco_unitario * vi.quantidade)                             as receita_bruta,
  sum(vi.desconto_unitario * vi.quantidade)                          as desconto,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade)    as receita_liquida,
  sum(vi.custo_unitario * vi.quantidade)
    filter (where vi.custo_unitario is not null)                     as custo_conhecido,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade)
    filter (where vi.custo_unitario is not null)
    - coalesce(sum(vi.custo_unitario * vi.quantidade)
      filter (where vi.custo_unitario is not null), 0)               as lucro_apurado,
  sum(vi.quantidade)                                                 as pecas,
  sum(vi.quantidade) filter (where vi.custo_unitario is null)        as pecas_sem_custo
from public.venda_itens vi
join public.vendas v on v.id = vi.venda_id
where v.status = 'concluida'
group by 1;

-- Profit is computed only over pieces whose cost is known, and the revenue in
-- that subtraction is restricted to the same pieces. Mixing full revenue with
-- partial cost would overstate profit exactly when the store trusts it least.

create or replace view public.vw_receita_marca as
select
  date_trunc('month', v.criado_em)                                as mes,
  m.id                                                            as marca_id,
  m.nome                                                          as marca,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade) as receita,
  sum(vi.quantidade)                                              as pecas
from public.venda_itens vi
join public.vendas v        on v.id = vi.venda_id
join public.itens_estoque i on i.id = vi.item_id
join public.marcas m        on m.id = i.marca_id
where v.status = 'concluida'
group by 1, 2, 3;

create or replace view public.vw_mais_vendidos as
select
  i.id                                                            as item_id,
  m.nome                                                          as marca,
  t.nome                                                          as tipo,
  i.tamanho,
  i.preco_venda,
  sum(vi.quantidade)                                              as vendidas,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade) as receita
from public.venda_itens vi
join public.vendas v        on v.id = vi.venda_id
join public.itens_estoque i on i.id = vi.item_id
join public.marcas m        on m.id = i.marca_id
join public.tipos_peca t    on t.id = i.tipo_id
where v.status = 'concluida'
  and v.criado_em >= now() - interval '90 days'
group by 1, 2, 3, 4, 5;

create or replace view public.vw_estoque_parado as
select
  i.id            as item_id,
  m.nome          as marca,
  t.nome          as tipo,
  i.tamanho,
  i.preco_venda,
  i.saldo,
  ultima.vendida_em,
  case when ultima.vendida_em is null then null
       else extract(day from now() - ultima.vendida_em)::integer end as dias_sem_venda
from public.itens_estoque i
join public.marcas m     on m.id = i.marca_id
join public.tipos_peca t on t.id = i.tipo_id
left join lateral (
  select max(v.criado_em) as vendida_em
    from public.venda_itens vi
    join public.vendas v on v.id = vi.venda_id
   where vi.item_id = i.id and v.status = 'concluida'
) ultima on true
where i.ativo;

-- No `saldo > 0` filter here on purpose: a line at zero is the most urgent
-- thing to reorder, and filtering it out in the view would make it invisible to
-- the "acabando" report. The stale report applies the filter itself.
```

- [ ] **Step 3: Push**

```bash
npx supabase db push --linked
```

- [ ] **Step 4: Verify the views return sane numbers**

In the SQL editor:
```sql
select * from public.vw_vendas_mes order by mes desc;
select * from public.vw_receita_marca order by mes desc, receita desc;
```
Expected: the current month's `receita_liquida` equals the sum of `total_liquido` from today's non-reversed sales (plus earlier days, if any). Cross-check against:
```sql
select sum(total_liquido) from public.vendas where status = 'concluida';
```
The two must agree to the cent. If they do not, a view is double-counting through a join.

- [ ] **Step 5: Verify a reversal drops out**

Reverse a sale, then re-run `vw_vendas_mes`.
Expected: the revenue falls by exactly that sale's `total_liquido`.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add supabase
git commit -m "feat: report views"
```

---

### Task 2: Report actions

**Files:**
- Create: `src/actions/relatorios.ts`

**Interfaces:**
- Produces:
  - `type ResumoMes = {mes: string, receitaBruta: number, desconto: number, receitaLiquida: number, custoConhecido: number, lucroApurado: number, pecas: number, pecasSemCusto: number}`
  - `type ReceitaMarca = {marca: string, receita: number, pecas: number}`
  - `type MaisVendido = {marca: string, tipo: string, tamanho: string | null, preco: number, vendidas: number, receita: number}`
  - `type ItemParado = {marca: string, tipo: string, tamanho: string | null, preco: number, saldo: number, diasSemVenda: number | null}`
  - `resumoDoMes(mesIso?: string): Promise<ResumoMes | null>`
  - `receitaPorMarca(mesIso?: string): Promise<ReceitaMarca[]>`
  - `maisVendidos(limite?: number): Promise<MaisVendido[]>`
  - `estoqueParado(diasMinimos?: number): Promise<ItemParado[]>`
  - `estoqueBaixo(): Promise<ItemParado[]>`

- [ ] **Step 1: Implement**

```typescript
// src/actions/relatorios.ts
'use server'

import { criarClienteServidor } from '@/lib/supabase/server'

export type ResumoMes = {
  mes: string
  receitaBruta: number
  desconto: number
  receitaLiquida: number
  custoConhecido: number
  lucroApurado: number
  pecas: number
  pecasSemCusto: number
}

export type ReceitaMarca = { marca: string; receita: number; pecas: number }

export type MaisVendido = {
  marca: string; tipo: string; tamanho: string | null
  preco: number; vendidas: number; receita: number
}

export type ItemParado = {
  marca: string; tipo: string; tamanho: string | null
  preco: number; saldo: number; diasSemVenda: number | null
}

/** First day of the current month, in ISO — the shape the views group by. */
function inicioDoMes(mesIso?: string): string {
  if (mesIso) return mesIso
  const agora = new Date()
  return new Date(Date.UTC(agora.getFullYear(), agora.getMonth(), 1)).toISOString()
}

export async function resumoDoMes(mesIso?: string): Promise<ResumoMes | null> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase
    .from('vw_vendas_mes').select('*').eq('mes', inicioDoMes(mesIso)).maybeSingle()

  if (!data) return null

  return {
    mes: data.mes,
    receitaBruta: Number(data.receita_bruta ?? 0),
    desconto: Number(data.desconto ?? 0),
    receitaLiquida: Number(data.receita_liquida ?? 0),
    custoConhecido: Number(data.custo_conhecido ?? 0),
    lucroApurado: Number(data.lucro_apurado ?? 0),
    pecas: Number(data.pecas ?? 0),
    pecasSemCusto: Number(data.pecas_sem_custo ?? 0),
  }
}

export async function receitaPorMarca(mesIso?: string): Promise<ReceitaMarca[]> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase
    .from('vw_receita_marca').select('marca, receita, pecas')
    .eq('mes', inicioDoMes(mesIso))
    .order('receita', { ascending: false })

  return (data ?? []).map((r) => ({
    marca: r.marca,
    receita: Number(r.receita ?? 0),
    pecas: Number(r.pecas ?? 0),
  }))
}

export async function maisVendidos(limite = 10): Promise<MaisVendido[]> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase
    .from('vw_mais_vendidos').select('*')
    .order('vendidas', { ascending: false }).limit(limite)

  return (data ?? []).map((r) => ({
    marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
    preco: Number(r.preco_venda), vendidas: Number(r.vendidas), receita: Number(r.receita ?? 0),
  }))
}

export async function estoqueParado(diasMinimos = 60): Promise<ItemParado[]> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase.from('vw_estoque_parado').select('*')

  // A piece that never sold is stale too, and it is the more interesting case:
  // it means the store bought something nobody wanted, not that a good seller
  // ran cold. `dias_sem_venda` is null for those, so the filter must let it in.
  // Zero-balance lines are excluded here — nothing is stuck if nothing is left.
  return (data ?? [])
    .filter((r) => Number(r.saldo) > 0)
    .filter((r) => r.dias_sem_venda === null || Number(r.dias_sem_venda) >= diasMinimos)
    .map((r) => ({
      marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
      preco: Number(r.preco_venda), saldo: Number(r.saldo),
      diasSemVenda: r.dias_sem_venda === null ? null : Number(r.dias_sem_venda),
    }))
    .sort((a, b) => (b.diasSemVenda ?? Infinity) - (a.diasSemVenda ?? Infinity))
}

export async function estoqueBaixo(): Promise<ItemParado[]> {
  const supabase = await criarClienteServidor()

  const [{ data: config }, { data }] = await Promise.all([
    supabase.from('configuracoes').select('estoque_minimo').single(),
    supabase.from('vw_estoque_parado').select('*'),
  ])

  const minimo = Number(config?.estoque_minimo ?? 1)

  return (data ?? [])
    .filter((r) => Number(r.saldo) <= minimo)
    .map((r) => ({
      marca: r.marca, tipo: r.tipo, tamanho: r.tamanho,
      preco: Number(r.preco_venda), saldo: Number(r.saldo),
      diasSemVenda: r.dias_sem_venda === null ? null : Number(r.dias_sem_venda),
    }))
}
```

- [ ] **Step 2: Verify the month total against the till**

Temporarily render `resumoDoMes()` on any page and compare `receitaLiquida` with the sum of today's day-close figures from Phase 2.
Expected: identical, to the cent.

- [ ] **Step 3: Commit point** *(owner triggers)*

```bash
git add src/actions/relatorios.ts
git commit -m "feat: report actions"
```

---

### Task 3: Month report screen

**Files:**
- Create: `src/app/(app)/relatorios/page.tsx`
- Modify: `src/app/(app)/layout.tsx` (nav gains "Relatórios")

**Interfaces:**
- Consumes: `resumoDoMes`, `receitaPorMarca`, `maisVendidos` (Task 2)

- [ ] **Step 1: Write the screen**

```tsx
// src/app/(app)/relatorios/page.tsx
import Link from 'next/link'
import { resumoDoMes, receitaPorMarca, maisVendidos } from '@/actions/relatorios'

const brl = (n: number) => `R$ ${n.toFixed(2)}`

export default async function RelatoriosPage() {
  const [resumo, marcas, vendidos] = await Promise.all([
    resumoDoMes(), receitaPorMarca(), maisVendidos(10),
  ])

  if (!resumo) {
    return <p className="text-neutral-500">Nenhuma venda registrada neste mês ainda.</p>
  }

  const parcial = resumo.pecasSemCusto > 0

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h1 className="text-xl font-semibold">Este mês</h1>

        <dl className="space-y-1">
          <div className="flex justify-between">
            <dt>Receita</dt><dd className="text-lg font-semibold">{brl(resumo.receitaLiquida)}</dd>
          </div>
          <div className="flex justify-between text-neutral-500">
            <dt>Descontos concedidos</dt><dd>{brl(resumo.desconto)}</dd>
          </div>
          <div className="flex justify-between text-neutral-500">
            <dt>Peças vendidas</dt><dd>{resumo.pecas}</dd>
          </div>
          <div className="flex justify-between border-t pt-1">
            <dt>Lucro apurado</dt><dd className="font-semibold">{brl(resumo.lucroApurado)}</dd>
          </div>
        </dl>

        {parcial && (
          <p className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm">
            ⚠ O lucro acima cobre apenas as peças com custo registrado.
            <strong> {resumo.pecasSemCusto}</strong> {resumo.pecasSemCusto === 1 ? 'peça vendida não tem' : 'peças vendidas não têm'} custo
            (vieram da contagem inicial ou de cadastro sem nota), então o lucro real é maior que este número.
            A receita acima, essa sim, está completa.
          </p>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Receita por marca</h2>
        {marcas.length === 0 ? (
          <p className="text-neutral-500">Sem vendas neste mês.</p>
        ) : (
          <ul className="divide-y">
            {marcas.map((m) => (
              <li key={m.marca} className="flex justify-between py-2">
                <span>{m.marca} <span className="text-sm text-neutral-500">· {m.pecas} peças</span></span>
                <span className="font-semibold">{brl(m.receita)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Mais vendidos (90 dias)</h2>
        {vendidos.length === 0 ? (
          <p className="text-neutral-500">Ainda não há histórico suficiente.</p>
        ) : (
          <ul className="divide-y">
            {vendidos.map((v, i) => (
              <li key={i} className="flex justify-between py-2">
                <span>{v.tipo} · {v.marca} · {v.tamanho ?? '—'}</span>
                <span>
                  {v.vendidas} un
                  <span className="ml-2 text-sm text-neutral-500">{brl(v.receita)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link href="/relatorios/parados" className="block rounded-lg border p-4 text-center">
        Estoque parado e baixo →
      </Link>
    </div>
  )
}
```

The partial-profit warning is written out in plain words rather than an asterisk. Six months from now nobody remembers why a number was partial, and a number that lies quietly is worse than no number.

- [ ] **Step 2: Add the nav item**

In `src/app/(app)/layout.tsx`, add to the nav (adjusting the column count):
```tsx
<Link href="/relatorios" className="p-4">Relatórios</Link>
```

If the nav now holds five items, switch it to a two-row grid rather than shrinking the tap targets — the bottom bar is used with a thumb.

- [ ] **Step 3: Verify**

Make sales across two brands, one with a discount, then open Relatórios.
Expected: revenue matches the day close, the brand list splits correctly, and the amber warning appears if any sold piece came from the initial count.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/relatorios" "src/app/(app)/layout.tsx"
git commit -m "feat: month report screen"
```

---

### Task 4: Stale and low stock screen

**Files:**
- Create: `src/app/(app)/relatorios/parados/page.tsx`

**Interfaces:**
- Consumes: `estoqueParado`, `estoqueBaixo` (Task 2)

- [ ] **Step 1: Write the screen**

```tsx
// src/app/(app)/relatorios/parados/page.tsx
import { estoqueParado, estoqueBaixo } from '@/actions/relatorios'

const brl = (n: number) => `R$ ${n.toFixed(2)}`

export default async function ParadosPage() {
  const [parados, baixos] = await Promise.all([estoqueParado(60), estoqueBaixo()])

  const capitalParado = parados.reduce((s, p) => s + p.preco * p.saldo, 0)

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-xl font-semibold">Estoque parado</h1>
        <p className="mb-2 text-sm text-neutral-500">
          Sem venda há 60 dias ou mais. {brl(capitalParado)} em preço de venda encalhado.
        </p>

        {parados.length === 0 ? (
          <p className="text-neutral-500">Nada parado. Tudo girando.</p>
        ) : (
          <ul className="divide-y">
            {parados.map((p, i) => (
              <li key={i} className="flex justify-between py-2">
                <span>
                  {p.tipo} · {p.marca} · {p.tamanho ?? '—'}
                  <br />
                  <span className="text-sm text-neutral-500">
                    {p.diasSemVenda === null ? 'nunca vendeu' : `${p.diasSemVenda} dias sem vender`}
                  </span>
                </span>
                <span className="text-right">
                  {brl(p.preco)}<br />
                  <span className="text-sm text-neutral-500">{p.saldo} un</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="font-semibold">Acabando</h2>
        <p className="mb-2 text-sm text-neutral-500">O que pedir na próxima compra.</p>

        {baixos.length === 0 ? (
          <p className="text-neutral-500">Nada no limite.</p>
        ) : (
          <ul className="divide-y">
            {baixos.map((b, i) => (
              <li key={i} className="flex justify-between py-2">
                <span>{b.tipo} · {b.marca} · {b.tamanho ?? '—'}</span>
                <span className="text-red-600">
                  {b.saldo === 0 ? 'esgotado' : `${b.saldo} un`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
```

"Nunca vendeu" is surfaced as its own label rather than folded into a day count, because it answers a different question: that piece was a buying mistake, not a fading seller.

- [ ] **Step 2: Verify**

Load a piece dated back (or adjust a `criado_em` in SQL for testing), then open the screen.
Expected: it appears under "Estoque parado" with the right day count, and pieces with balance at or below `estoque_minimo` appear under "Acabando".

- [ ] **Step 3: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/relatorios/parados"
git commit -m "feat: stale and low stock screen"
```

---

### Task 5: CSV export

**Files:**
- Create: `src/lib/csv.ts`, `src/app/api/exportar/route.ts`
- Test: `tests/unit/csv.test.ts`
- Modify: `src/app/(app)/relatorios/page.tsx` (add the download link)

**Interfaces:**
- Produces: `paraCsv(linhas: Record<string, unknown>[]): string`; route `GET /api/exportar?tabela=<nome>` returning `text/csv`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/csv.test.ts
import { describe, it, expect } from 'vitest'
import { paraCsv } from '@/lib/csv'

describe('paraCsv', () => {
  it('escreve cabeçalho e linhas', () => {
    expect(paraCsv([{ nome: 'Camiseta', saldo: 3 }])).toBe('nome,saldo\r\nCamiseta,3')
  })

  it('escapa campo com vírgula', () => {
    expect(paraCsv([{ nome: 'Camiseta, azul' }])).toBe('nome\r\n"Camiseta, azul"')
  })

  it('escapa aspas duplicando', () => {
    expect(paraCsv([{ nome: 'Camiseta "P"' }])).toBe('nome\r\n"Camiseta ""P"""')
  })

  it('escapa quebra de linha', () => {
    expect(paraCsv([{ obs: 'linha1\nlinha2' }])).toBe('obs\r\n"linha1\nlinha2"')
  })

  it('escreve vazio para null e undefined', () => {
    expect(paraCsv([{ a: null, b: undefined }])).toBe('a,b\r\n,')
  })

  it('devolve string vazia para lista vazia', () => {
    expect(paraCsv([])).toBe('')
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- csv`
Expected: FAIL, cannot resolve `@/lib/csv`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/csv.ts

/** RFC 4180 escaping: quote when the value holds a comma, quote or newline. */
function campo(valor: unknown): string {
  if (valor === null || valor === undefined) return ''

  const texto = String(valor)
  if (!/[",\r\n]/.test(texto)) return texto

  return `"${texto.replace(/"/g, '""')}"`
}

export function paraCsv(linhas: Record<string, unknown>[]): string {
  if (linhas.length === 0) return ''

  const colunas = Object.keys(linhas[0])
  const cabecalho = colunas.map(campo).join(',')
  const corpo = linhas.map((l) => colunas.map((c) => campo(l[c])).join(','))

  return [cabecalho, ...corpo].join('\r\n')
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- csv`
Expected: PASS, 6 tests.

- [ ] **Step 5: Write the export route**

```typescript
// src/app/api/exportar/route.ts
import { NextResponse, type NextRequest } from 'next/server'
import { criarClienteServidor } from '@/lib/supabase/server'
import { paraCsv } from '@/lib/csv'

// Allow-list: a table name straight from the query string would be an open
// door to anything the session can read.
const TABELAS = [
  'marcas', 'tipos_peca', 'itens_estoque', 'vendas', 'venda_itens', 'movimentos_estoque',
] as const

export async function GET(request: NextRequest) {
  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Não autorizado', { status: 401 })

  const tabela = request.nextUrl.searchParams.get('tabela') ?? ''
  if (!(TABELAS as readonly string[]).includes(tabela)) {
    return new NextResponse('Tabela inválida', { status: 400 })
  }

  const { data, error } = await supabase.from(tabela).select('*')
  if (error) return new NextResponse('Falha ao exportar', { status: 500 })

  const csv = paraCsv((data ?? []) as Record<string, unknown>[])
  const hoje = new Date().toISOString().slice(0, 10)

  return new NextResponse(csv, {
    headers: {
      // BOM so Excel in pt-BR opens accented text correctly instead of showing
      // "CAMISETA BÃSICA".
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vitrine-${tabela}-${hoje}.csv"`,
    },
  })
}
```

Prefix the body with a BOM so Excel honours UTF-8:
```typescript
  return new NextResponse('﻿' + csv, { /* headers as above */ })
```

- [ ] **Step 6: Add the download links**

At the bottom of `src/app/(app)/relatorios/page.tsx`:

```tsx
      <section>
        <h2 className="mb-2 font-semibold">Backup</h2>
        <p className="mb-2 text-sm text-neutral-500">
          Baixe uma cópia dos dados. Uma vez por mês já protege a loja.
        </p>
        <div className="flex flex-wrap gap-2">
          {['itens_estoque', 'vendas', 'venda_itens', 'movimentos_estoque', 'marcas', 'tipos_peca'].map((t) => (
            <a key={t} href={`/api/exportar?tabela=${t}`} className="rounded-lg border px-4 py-2 text-sm">
              {t}.csv
            </a>
          ))}
        </div>
      </section>
```

- [ ] **Step 7: Verify**

Tap `itens_estoque.csv` on the phone and open the file.
Expected: a CSV with a header row, accents intact, and one row per stock line. Then try `/api/exportar?tabela=auth.users`.
Expected: HTTP 400, not a data dump.

- [ ] **Step 8: Commit point** *(owner triggers)*

```bash
git add src/lib/csv.ts src/app/api tests/unit/csv.test.ts "src/app/(app)/relatorios/page.tsx"
git commit -m "feat: CSV export"
```

---

### Task 6: Installable PWA

**Files:**
- Create: `src/app/manifest.ts`, `public/sw.js`, `public/icone-192.png`, `public/icone-512.png`
- Modify: `src/app/layout.tsx` (viewport, theme colour, service worker registration)

**Interfaces:**
- Produces: a valid web manifest at `/manifest.webmanifest` and a registered service worker

- [ ] **Step 1: Create the icons**

Produce two square PNGs — 192×192 and 512×512 — with the store name or initials on a solid background, and place them in `public/`. Keep the artwork inside the middle 80% so Android's mask does not clip it.

- [ ] **Step 2: Write the manifest**

```typescript
// src/app/manifest.ts
import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Vitrine Modas — Estoque',
    short_name: 'Vitrine',
    description: 'Controle de estoque da loja Vitrine Modas',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#000000',
    lang: 'pt-BR',
    icons: [
      { src: '/icone-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
```

- [ ] **Step 3: Write the minimal service worker**

```javascript
// public/sw.js
// Exists only to satisfy the browser's installability requirement.
//
// It deliberately does NOT cache anything in THIS phase.
// A cached stock balance is worse than no app at all: it would let someone
// sell a piece the system already knows is gone.
// Phase 6 (venda-offline) replaces this file with an app-shell cache. It still
// never caches data — offline stock lives in IndexedDB, which the app controls.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {
  // No-op: every request goes to the network as usual.
})
```

- [ ] **Step 4: Register it and set the viewport**

```tsx
// src/app/layout.tsx
import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Vitrine Modas',
  description: 'Controle de estoque',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Vitrine' },
}

export const viewport: Viewport = {
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,   // stops iOS zooming when a field gets focus at the counter
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function () {
                  navigator.serviceWorker.register('/sw.js').catch(function () {})
                })
              }
            `,
          }}
        />
      </body>
    </html>
  )
}
```

- [ ] **Step 5: Verify installability**

Deploy, open the site on an Android phone in Chrome, and use the menu.
Expected: "Instalar app" / "Adicionar à tela inicial" is offered. After installing, the app opens without a browser bar and shows the icon on the home screen. On iOS, use Share → "Adicionar à Tela de Início" (Safari has no install prompt; this is expected, not a bug).

- [ ] **Step 6: Verify no stale data**

With the app installed, sell a piece on the phone and check the balance on another device.
Expected: both agree after a refresh. If the installed app shows an outdated balance, the service worker is caching data and must be corrected — that is the one failure mode this file must never have, in this phase or any later one.

- [ ] **Step 7: Commit point** *(owner triggers)*

```bash
git add src/app/manifest.ts public/sw.js public/icone-*.png src/app/layout.tsx
git commit -m "feat: installable PWA"
```

---

### Task 7: Empty and error states

**Files:**
- Create: `src/app/(app)/error.tsx`, `src/app/(app)/loading.tsx`, `src/app/not-found.tsx`

**Interfaces:**
- Produces: user-facing fallbacks for failures and slow loads

- [ ] **Step 1: Write the error boundary**

```tsx
// src/app/(app)/error.tsx
'use client'

export default function Erro({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Alguma coisa falhou</h1>
      <p className="text-neutral-600">
        A operação não foi concluída. Se você estava registrando uma venda, ela <strong>não</strong> foi
        gravada — confira em &quot;Hoje&quot; antes de repetir.
      </p>
      <button onClick={reset} className="w-full rounded-lg bg-black p-4 text-white">
        Tentar de novo
      </button>
    </div>
  )
}
```

Telling the operator what did *not* happen matters more than the stack trace: transactions are all-or-nothing, so "it was not saved" is both true and actionable, and it stops someone from ringing the same sale twice.

- [ ] **Step 2: Write the loading state**

```tsx
// src/app/(app)/loading.tsx
export default function Carregando() {
  return <p className="p-6 text-center text-neutral-500">Carregando…</p>
}
```

- [ ] **Step 3: Write the 404**

```tsx
// src/app/not-found.tsx
import Link from 'next/link'

export default function NaoEncontrado() {
  return (
    <div className="space-y-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Página não encontrada</h1>
      <Link href="/" className="inline-block rounded-lg bg-black px-6 py-3 text-white">
        Ir para a venda
      </Link>
    </div>
  )
}
```

- [ ] **Step 4: Verify**

Temporarily throw inside a Server Component and load the page.
Expected: the friendly message with a working "Tentar de novo", not a stack trace. Remove the throw afterwards.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/error.tsx" "src/app/(app)/loading.tsx" src/app/not-found.tsx
git commit -m "feat: error, loading and not-found states"
```

---

### Task 8: Full-run verification

- [ ] **Step 1: Unit suite**

Run: `npm test`
Expected: PASS, including the 6 new `csv` tests.

- [ ] **Step 2: Integration suite**

Run: `npm run test:db`
Expected: PASS, unchanged from earlier phases.

- [ ] **Step 3: Production build**

Run: `npm run build`
Expected: no type errors.

- [ ] **Step 4: Reports agree with the ledger**

```sql
select
  (select sum(total_liquido) from public.vendas where status = 'concluida')          as pelas_vendas,
  (select sum(receita_liquida) from public.vw_vendas_mes)                            as pelas_views;
```
Expected: **the two values are equal.** A mismatch means a view's join is multiplying rows — the classic reporting bug, and the reason this check exists rather than a visual comparison.

- [ ] **Step 5: Reversal does not leak into reports**

Reverse a sale, then re-run the query above.
Expected: both sides drop by the same amount and still match.

- [ ] **Step 6: Install and use on the store phone**

Install the app, make a sale, check Relatórios, download `itens_estoque.csv`.
Expected: all four work from the installed app, without a browser bar.

- [ ] **Step 7: Take the first backup**

Download all six CSVs and store them outside the phone (e-mail, cloud drive, anywhere off-device).
Expected: files open with accents intact. **This is the moment the store stops being one accident away from losing its inventory** — the Supabase free plan offers no convenient restore.

---

## What this phase deliberately does not do

- **No offline mode in this phase.** The service worker caches nothing here. Offline selling was approved later (owner, 2026-08-17) and is Phase 6's job; a balance cached at the HTTP layer would still be actively dangerous, which is why Phase 6 uses IndexedDB instead.
- **No charts.** Numbers in a list read fine on a phone and cost nothing to maintain. If the owner later wants a trend line, it is additive.
- **No scheduled backups.** Export is a button someone presses. Automating it needs a place to send files and credentials to manage — a separate decision, not a silent addition.
- **No cost back-fill.** Pieces from the initial count stay without cost forever; profit becomes complete as they sell through and invoiced stock replaces them.
