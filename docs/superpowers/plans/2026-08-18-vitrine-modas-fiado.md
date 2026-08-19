# Vitrine Modas — Store Credit and Split Payment Implementation Plan (Phase 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one sale be paid by several methods at once — part cash now, part *fiado* (informal store credit) — recording who took the credit, how much they owe, and every payment they make against it.

**Architecture:** `vendas.forma_pagamento` (a single `text` column) is replaced by a `venda_pagamentos` child table, so a sale carries N payments that must sum to its exact net total. **Fiado is a payment method like any other** — it sits in the same `forma` check list as pix, dinheiro and cartão, and the person at the counter picks it from the same list. What sets it apart is one derived flag: the money has not reached the drawer yet. Revenue is still recognised at the sale (the goods left, the profit happened); the cash figure counts payments where `no_caixa` is true, which excludes the fiado line at sale time and includes the repayment whenever it arrives. A customer's balance is a **view** derived from `venda_pagamentos` minus `pagamentos_fiado`, never a stored counter, so a reversed sale cancels its debt automatically and no counter can drift out of sync with the ledger.

**Tech Stack:** Supabase Postgres (tables, `security invoker` RPCs, `security_invoker` views) · Next.js 16 Server Actions · Vitest (unit + integration)

**Spec:** `docs/superpowers/specs/2026-08-16-vitrine-modas-inventory-design.md` — plus the two decisions taken with the owner on 2026-08-17 (recorded in `~/.claude/projects/C--Dev-vitrine-modas/memory/venda-fiado-e-pagamento-misto.md`):
1. **Fiado is an open balance, not scheduled instalments.** The customer owes an amount and pays whatever they can, whenever they can. No due dates, no overdue logic.
2. **A customer record stores name + phone**, searchable by name, so the same person cannot become two records with the debt split between them.

Screens are prototyped at `https://claude.ai/code/artifact/b916a92d-1cb8-45f6-9112-91ebc347bac5` — section **F** (`F1` split payment, `F2` pick customer, `F3` who owes, `F4` customer account).

## Global Constraints

- **Node.js 24**, TypeScript ≥ 5.9, Next.js 16.3.1, React 19.2.8 — unchanged.
- **Money is `numeric(10,2)` in Postgres and integer cents in TypeScript comparisons.** Never compare money with `===` on floats; `0.1 + 0.2 !== 0.3` will silently reject a valid split.
- **Every new RPC is `security invoker`** with `set search_path = public`, then `revoke execute ... from public, anon` and `grant execute ... to authenticated, service_role` — matching `20260817210944_rpc.sql`.
- **Every new view carries `with (security_invoker = true)`** and is followed by `revoke select ... from anon`. Without the first, the view bypasses RLS; without the second, Supabase's automatic grant exposes it to the unauthenticated internet.
- **Reversed sales are excluded from every figure.** `vendas.status = 'concluida'` filters every query touching money — including the debt balance. A reversed fiado sale must cancel the debt it created.
- **Customer names are matched with `public.normalizar()`**, the existing accent- and case-folding function, so "Maria" and "maria santos " cannot both be created.
- **A fiado repayment is never revenue.** It reduces a receivable. Counting it as a sale would double-count the month's turnover.
- **Never run `git commit` without the owner's explicit request.** Steps below that say "Commit" mean: stage and prepare the message, then wait to be asked.

---

## File Structure

```
supabase/migrations/
├── <ts>_fiado_schema.sql         # clientes, venda_pagamentos, pagamentos_fiado, RLS, backfill
├── <ts>_fiado_rpc.sql            # registrar_venda v2 (breaking), receber_pagamento_fiado
└── <ts>_fiado_views.sql          # vw_saldo_cliente, vw_pagamentos_mes
src/
├── lib/
│   ├── pagamentos.ts             # split validation — pure, no I/O
│   └── desconto.ts               # reais <-> percent mirror — pure, no I/O
└── actions/
    ├── clientes.ts               # search and create customers
    ├── fiado.ts                  # who owes, statement, take a repayment
    └── vendas.ts                 # MODIFIED: finalizarVenda takes payments, not one method
tests/
├── unit/
│   ├── pagamentos.test.ts
│   └── desconto.test.ts
└── integracao/
    ├── setup.ts                  # MODIFIED: register/clean customers
    └── fiado.test.ts
```

`src/lib/pagamentos.ts` and `src/lib/desconto.ts` are separate files on purpose: both are pure arithmetic with rounding traps, they are the only parts of this feature testable without a database, and keeping them out of the actions is what makes the cent-level tests cheap to run.

---

### Task 1: Split-payment validation

The rule that makes split payment safe: the parts must sum to the sale's exact net total. Get this wrong and the store books a sale for less money than the customer handed over.

**Files:**
- Create: `src/lib/pagamentos.ts`
- Test: `tests/unit/pagamentos.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type FormaPagamento = 'pix' | 'dinheiro' | 'cartao' | 'fiado'`
  - `type Pagamento = { forma: FormaPagamento; valor: number; clienteId?: string }`
  - `type Rateio = { ok: true } | { ok: false; erro: string }`
  - `emCentavos(valor: number): number`
  - `validarRateio(totalLiquido: number, pagamentos: Pagamento[]): Rateio`

- [ ] **Step 1: Write the failing test**

```typescript
// tests/unit/pagamentos.test.ts
import { describe, it, expect } from 'vitest'
import { emCentavos, validarRateio, type Pagamento } from '@/lib/pagamentos'

const dinheiro = (valor: number): Pagamento => ({ forma: 'dinheiro', valor })
const fiado = (valor: number): Pagamento => ({ forma: 'fiado', valor, clienteId: 'c1' })

describe('emCentavos', () => {
  it('converte reais em centavos inteiros', () => {
    expect(emCentavos(189.9)).toBe(18990)
    expect(emCentavos(0.1)).toBe(10)
  })

  it('arredonda a sujeira de ponto flutuante em vez de truncar', () => {
    // 8.29 * 100 === 828.9999999999999 em IEEE-754; truncar (Math.floor) daria 828.
    expect(emCentavos(8.29)).toBe(829)
  })
})

describe('validarRateio', () => {
  it('aceita um pagamento unico que fecha o total', () => {
    expect(validarRateio(189.9, [dinheiro(189.9)])).toEqual({ ok: true })
  })

  it('aceita dinheiro mais fiado que somam o total', () => {
    expect(validarRateio(189.9, [dinheiro(100), fiado(89.9)])).toEqual({ ok: true })
  })

  it('aceita soma que so fecha em centavos, nao em float', () => {
    // 0.1 + 0.2 === 0.30000000000000004 — comparar floats reprovaria esta venda.
    expect(validarRateio(0.3, [dinheiro(0.1), dinheiro(0.2)])).toEqual({ ok: true })
  })

  it('recusa quando falta dinheiro', () => {
    expect(validarRateio(189.9, [dinheiro(100)])).toEqual({
      ok: false,
      erro: 'Falta R$ 89,90 para fechar a venda.',
    })
  })

  it('recusa quando passa do total', () => {
    expect(validarRateio(100, [dinheiro(60), dinheiro(50)])).toEqual({
      ok: false,
      erro: 'Passou R$ 10,00 do total da venda.',
    })
  })

  it('recusa lista vazia', () => {
    expect(validarRateio(100, [])).toEqual({
      ok: false,
      erro: 'Escolha ao menos uma forma de pagamento.',
    })
  })

  it('recusa valor zero ou negativo', () => {
    expect(validarRateio(100, [dinheiro(100), dinheiro(0)])).toEqual({
      ok: false,
      erro: 'Todo pagamento precisa de um valor maior que zero.',
    })
  })

  it('recusa fiado sem cliente — a divida ficaria sem dono', () => {
    expect(validarRateio(100, [{ forma: 'fiado', valor: 100 }])).toEqual({
      ok: false,
      erro: 'Escolha quem está levando fiado.',
    })
  })

  it('recusa cliente numa forma que nao e fiado', () => {
    expect(validarRateio(100, [{ forma: 'pix', valor: 100, clienteId: 'c1' }])).toEqual({
      ok: false,
      erro: 'Só o fiado fica no nome de alguém.',
    })
  })

  it('recusa dois fiados na mesma venda', () => {
    expect(validarRateio(100, [fiado(50), fiado(50)])).toEqual({
      ok: false,
      erro: 'Uma venda só pode ter um fiado.',
    })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/unit/pagamentos.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/pagamentos"`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/lib/pagamentos.ts
//
// Uma venda pode ser paga por varias formas ao mesmo tempo (parte dinheiro,
// parte fiado). A soma das partes tem que bater com o total liquido exato —
// e a comparacao acontece em centavos inteiros, nunca em float.

export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao' | 'fiado'

export type Pagamento = {
  forma: FormaPagamento
  valor: number
  /** So o fiado tem dono: e a pessoa que ficou devendo. */
  clienteId?: string
}

export type Rateio = { ok: true } | { ok: false; erro: string }

/** Reais -> centavos inteiros. Arredonda porque 8.29 * 100 = 828.99999... */
export function emCentavos(valor: number): number {
  return Math.round(valor * 100)
}

function emReais(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',')
}

export function validarRateio(totalLiquido: number, pagamentos: Pagamento[]): Rateio {
  if (pagamentos.length === 0) {
    return { ok: false, erro: 'Escolha ao menos uma forma de pagamento.' }
  }

  for (const p of pagamentos) {
    if (emCentavos(p.valor) <= 0) {
      return { ok: false, erro: 'Todo pagamento precisa de um valor maior que zero.' }
    }
    if (p.forma === 'fiado' && !p.clienteId) {
      return { ok: false, erro: 'Escolha quem está levando fiado.' }
    }
    if (p.forma !== 'fiado' && p.clienteId) {
      return { ok: false, erro: 'Só o fiado fica no nome de alguém.' }
    }
  }

  // Duas linhas de fiado na mesma venda dariam duas dividas separadas pela
  // mesma peca — sempre erro de digitacao, nunca intencao.
  if (pagamentos.filter((p) => p.forma === 'fiado').length > 1) {
    return { ok: false, erro: 'Uma venda só pode ter um fiado.' }
  }

  const alvo = emCentavos(totalLiquido)
  const soma = pagamentos.reduce((acc, p) => acc + emCentavos(p.valor), 0)

  if (soma < alvo) return { ok: false, erro: `Falta R$ ${emReais(alvo - soma)} para fechar a venda.` }
  if (soma > alvo) return { ok: false, erro: `Passou R$ ${emReais(soma - alvo)} do total da venda.` }

  return { ok: true }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/unit/pagamentos.test.ts`
Expected: PASS — 12 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pagamentos.ts tests/unit/pagamentos.test.ts
git commit -m "feat: validacao de rateio de pagamento em centavos"
```

---

### Task 2: Discount mirror (reais <-> percent)

Screen `B4` promises: type in one field, the other fills itself. The trap is the round trip — 10% of R$ 305,70 is R$ 30,57, and R$ 30,57 back into percent must read 10,00 and not 9,999...

**Files:**
- Create: `src/lib/desconto.ts`
- Test: `tests/unit/desconto.test.ts`

**Interfaces:**
- Consumes: `emCentavos` from `src/lib/pagamentos.ts` (Task 1).
- Produces:
  - `reaisDePercentual(subtotal: number, percentual: number): number`
  - `percentualDeReais(subtotal: number, reais: number): number`

- [ ] **Step 1: Write the failing test**

```typescript
// tests/unit/desconto.test.ts
import { describe, it, expect } from 'vitest'
import { reaisDePercentual, percentualDeReais } from '@/lib/desconto'

describe('reaisDePercentual', () => {
  it('calcula o desconto em reais, arredondado ao centavo', () => {
    expect(reaisDePercentual(305.7, 10)).toBe(30.57)
    expect(reaisDePercentual(189.9, 15)).toBe(28.49) // 28.485 -> 28.49
  })

  it('devolve zero para percentual zero', () => {
    expect(reaisDePercentual(305.7, 0)).toBe(0)
  })

  it('nao passa do subtotal', () => {
    expect(reaisDePercentual(100, 150)).toBe(100)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(reaisDePercentual(0, 10)).toBe(0)
  })
})

describe('percentualDeReais', () => {
  it('calcula o percentual com duas casas', () => {
    expect(percentualDeReais(305.7, 20)).toBe(6.54)
    expect(percentualDeReais(100, 10)).toBe(10)
  })

  it('devolve zero quando o subtotal e zero, sem dividir por zero', () => {
    expect(percentualDeReais(0, 20)).toBe(0)
  })

  it('nao passa de 100%', () => {
    expect(percentualDeReais(100, 150)).toBe(100)
  })
})

describe('ida e volta', () => {
  it('percentual redondo volta identico — o campo espelho nao pode tremer', () => {
    for (const subtotal of [305.7, 189.9, 87.9, 1284.6]) {
      for (const pct of [5, 10, 15, 20, 50]) {
        const reais = reaisDePercentual(subtotal, pct)
        expect(percentualDeReais(subtotal, reais)).toBeCloseTo(pct, 1)
      }
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/unit/desconto.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/desconto"`.

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/lib/desconto.ts
//
// Os dois campos de desconto da tela do carrinho sao espelho um do outro:
// preencheu reais, a porcentagem aparece; preencheu porcentagem, os reais
// aparecem. Ambos saem arredondados ao centavo / centesimo para o valor
// exibido ser exatamente o valor gravado.

import { emCentavos } from '@/lib/pagamentos'

export function reaisDePercentual(subtotal: number, percentual: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || percentual <= 0) return 0
  const centavos = Math.min(base, Math.round((base * percentual) / 100))
  return centavos / 100
}

export function percentualDeReais(subtotal: number, reais: number): number {
  const base = emCentavos(subtotal)
  if (base <= 0 || reais <= 0) return 0
  const desconto = Math.min(base, emCentavos(reais))
  return Math.round((desconto / base) * 10000) / 100
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/unit/desconto.test.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/desconto.ts tests/unit/desconto.test.ts
git commit -m "feat: espelho de desconto entre reais e porcentagem"
```

---

### Task 3: Schema — customers, sale payments, repayments

**Files:**
- Create: `supabase/migrations/<ts>_fiado_schema.sql` (generate with `npx supabase migration new fiado_schema`)
- Modify: nothing in `src/` yet.

**Interfaces:**
- Consumes: `public.normalizar(text)` and `public.profiles(id)` from `20260817181956_schema.sql`.
- Produces: tables `public.clientes`, `public.venda_pagamentos`, `public.pagamentos_fiado`. Column `vendas.forma_pagamento` **no longer exists** after this task.

- [ ] **Step 1: Generate the migration file**

Run: `npx supabase migration new fiado_schema`
Expected: creates `supabase/migrations/<timestamp>_fiado_schema.sql`, empty.

- [ ] **Step 2: Write the migration**

```sql
-- Fiado: o cliente leva a peca e paga depois, quanto puder, sem data marcada.
--
-- Tres tabelas novas e uma coluna que sai. `vendas.forma_pagamento` era um
-- text unico — nao cabe uma venda paga metade em dinheiro e metade fiado.

create table public.clientes (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (length(trim(nome)) > 0),
  telefone    text,
  criado_em   timestamptz not null default now(),
  criado_por  uuid not null references public.profiles(id)
);

-- Sem isto, "Maria" e "maria santos " viram dois cadastros e a divida da mesma
-- pessoa fica rachada em dois lugares — o erro que ja acontecia com marcas.
create unique index clientes_nome_uidx on public.clientes (public.normalizar(nome));
create index clientes_nome_busca_idx on public.clientes (public.normalizar(nome) text_pattern_ops);

-- Uma venda passa a ter N pagamentos. A soma e validada na RPC, nao aqui:
-- um CHECK de tabela nao enxerga as linhas irmas.
create table public.venda_pagamentos (
  id          uuid primary key default gen_random_uuid(),
  venda_id    uuid not null references public.vendas(id) on delete cascade,
  forma       text not null check (forma in ('pix', 'dinheiro', 'cartao', 'fiado')),
  valor       numeric(10,2) not null check (valor > 0),
  cliente_id  uuid references public.clientes(id),
  constraint fiado_tem_dono check (
    (forma =  'fiado' and cliente_id is not null) or
    (forma <> 'fiado' and cliente_id is null)
  )
);

create index venda_pagamentos_venda_idx   on public.venda_pagamentos (venda_id);
create index venda_pagamentos_cliente_idx on public.venda_pagamentos (cliente_id) where cliente_id is not null;

-- O que o cliente pagou depois, abatendo a divida. Nao aceita 'fiado':
-- pagar uma divida com outra divida nao existe.
create table public.pagamentos_fiado (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id),
  valor       numeric(10,2) not null check (valor > 0),
  forma       text not null check (forma in ('pix', 'dinheiro', 'cartao')),
  observacao  text,
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null references public.profiles(id)
);

create index pagamentos_fiado_cliente_idx on public.pagamentos_fiado (cliente_id);

-- Backfill: cada venda existente vira exatamente um pagamento do valor cheio.
insert into public.venda_pagamentos (venda_id, forma, valor)
select id, forma_pagamento, total_liquido
from public.vendas
where total_liquido > 0;

-- Vendas de total zero (se houver) ficariam sem pagamento nenhum; o CHECK
-- valor > 0 as recusaria. Nao ha o que registrar nelas, entao seguem sem linha.

alter table public.vendas drop column forma_pagamento;

-- RLS: mesmo padrao das demais tabelas — a loja usa uma conta compartilhada,
-- o que a RLS bloqueia aqui e a internet nao autenticada.
alter table public.clientes          enable row level security;
alter table public.venda_pagamentos  enable row level security;
alter table public.pagamentos_fiado  enable row level security;

create policy "autenticado_tudo" on public.clientes         for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.venda_pagamentos for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.pagamentos_fiado for all to authenticated using (true) with check (true);
```

- [ ] **Step 3: Apply the migration**

Run: `npm run db:push`
Expected: `Finished supabase db push.` — no error. If it fails on `drop column forma_pagamento` because a view depends on it, that is a real finding: check with the query in Step 4 before forcing anything.

- [ ] **Step 4: Verify the backfill and the drop**

Run:
```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
(async()=>{
  const {count:vendas}=await s.from('vendas').select('*',{count:'exact',head:true});
  const {count:pags}=await s.from('venda_pagamentos').select('*',{count:'exact',head:true});
  console.log('vendas:',vendas,'pagamentos:',pags);
  const {error}=await s.from('vendas').select('forma_pagamento').limit(1);
  console.log('coluna forma_pagamento removida:', !!error);
})();
"
```
Expected: `pagamentos` equals `vendas` (every old sale got one payment row), and `coluna forma_pagamento removida: true`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_fiado_schema.sql
git commit -m "feat: schema de fiado — clientes, pagamentos por venda e abatimentos"
```

---

### Task 4: `registrar_venda` v2 — breaking signature change

The old `registrar_venda(jsonb, text)` no longer compiles against the schema: it inserts into a column that is gone. It is **dropped**, not kept alongside — two live versions of the sale RPC is exactly how a store ends up with sales recorded two different ways.

**Files:**
- Create: `supabase/migrations/<ts>_fiado_rpc.sql` (generate with `npx supabase migration new fiado_rpc`)
- Create: `tests/integracao/fiado.test.ts`
- Modify: `tests/integracao/setup.ts` (register and clean customers)

**Interfaces:**
- Consumes: `public.clientes`, `public.venda_pagamentos` (Task 3).
- Produces: `public.registrar_venda(p_itens jsonb, p_pagamentos jsonb) returns uuid`. Each element of `p_pagamentos` is `{"forma": text, "valor": numeric, "cliente_id": uuid|null}`.

- [ ] **Step 1: Extend the integration test helpers**

Add to `tests/integracao/setup.ts` — extend the existing `RegistroDeTeste` type and `novoRegistro`, and add the two helpers:

```typescript
// tests/integracao/setup.ts — ALTERACOES

// 1. Acrescente `clientes` ao tipo:
export type RegistroDeTeste = {
  marcas: string[]
  tipos: string[]
  itens: string[]
  clientes: string[]
}

// 2. Acrescente `clientes` ao objeto devolvido:
export function novoRegistro(): RegistroDeTeste {
  return { marcas: [], tipos: [], itens: [], clientes: [] }
}

// 3. Novo helper — acrescente ao fim do arquivo:
/** Cria um cliente isolado para os testes de fiado. */
export async function criarClienteDeTeste(
  supabase: SupabaseClient,
  registro: RegistroDeTeste,
) {
  const sufixo = crypto.randomUUID().slice(0, 8)
  const { data: { user } } = await supabase.auth.getUser()

  const { data, error } = await supabase
    .from('clientes')
    .insert({ nome: `ClienteTeste${sufixo}`, telefone: '(88) 90000-0000', criado_por: user!.id })
    .select('id, nome')
    .single()
  if (error) throw new Error(`Falha ao criar cliente de teste: ${error.message}`)

  registro.clientes.push(data!.id as string)
  return { clienteId: data!.id as string, nome: data!.nome as string }
}
```

Then, inside the existing `limparRegistro`, **before** the `itens` block (repayments and payments reference customers, and payments reference sales that the item cleanup deletes):

```typescript
  // Abatimentos primeiro: eles seguram o cliente por FK.
  if (registro.clientes.length > 0) {
    await supabase.from('pagamentos_fiado').delete().in('cliente_id', registro.clientes)
  }
```

And **after** the `itens` block, before the `tipos` block:

```typescript
  if (registro.clientes.length > 0) {
    await supabase.from('clientes').delete().in('id', registro.clientes)
    registro.clientes.length = 0
  }
```

`venda_pagamentos` needs no explicit delete: it cascades from `vendas`, which `limparRegistro` already removes.

- [ ] **Step 2: Write the failing test**

```typescript
// tests/integracao/fiado.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, criarItemDeTeste, criarClienteDeTeste,
  novoRegistro, limparRegistro, type RegistroDeTeste,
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
  // p_custo_unitario, p_descricao_origem e p_nf_chave tem default null — omitidos.
  await supabase.rpc('dar_entrada', {
    p_item_id: itemId, p_quantidade: saldo, p_tipo: 'entrada_manual',
  })
  return itemId
}

describe('registrar_venda com rateio', () => {
  it('aceita venda paga so em dinheiro', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    })
    expect(error).toBeNull()
    expect(data).toBeTruthy()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('forma, valor').eq('venda_id', data)
    expect(pags).toHaveLength(1)
    expect(Number(pags![0].valor)).toBe(100)
  })

  it('aceita dinheiro mais fiado e guarda o dono da divida', async () => {
    const itemId = await itemComSaldo(189.9, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const { data: vendaId, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 189.9, desconto_unitario: 0 }],
      p_pagamentos: [
        { forma: 'dinheiro', valor: 100 },
        { forma: 'fiado', valor: 89.9, cliente_id: clienteId },
      ],
    })
    expect(error).toBeNull()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('forma, valor, cliente_id').eq('venda_id', vendaId)
    expect(pags).toHaveLength(2)
    const oFiado = pags!.find((p) => p.forma === 'fiado')!
    expect(Number(oFiado.valor)).toBe(89.9)
    expect(oFiado.cliente_id).toBe(clienteId)
  })

  it('recusa quando a soma dos pagamentos nao fecha o total', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 90 }],
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('nao fecha')
  })

  it('recusa fiado sem cliente', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100 }],
    })
    expect(error).not.toBeNull()
  })

  it('nao deixa rastro quando o rateio e invalido — a venda inteira volta atras', async () => {
    const itemId = await itemComSaldo(100, 3)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 90 }],
    })
    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(3) // nada foi baixado
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm run test:db -- tests/integracao/fiado.test.ts`
Expected: FAIL — every test errors with `Could not find the function public.registrar_venda(p_itens, p_pagamentos)`.

- [ ] **Step 4: Write the migration**

Run `npx supabase migration new fiado_rpc`, then write:

```sql
-- A assinatura antiga inseria em vendas.forma_pagamento, coluna que nao existe
-- mais. Ela sai: manter as duas vivas e como a loja acaba com vendas gravadas
-- de dois jeitos diferentes.
drop function if exists public.registrar_venda(jsonb, text);

create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb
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
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;
  if jsonb_array_length(p_pagamentos) = 0 then raise exception 'venda sem forma de pagamento'; end if;

  insert into vendas (usuario_id) values (v_usuario) returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    -- O CHECK saldo >= 0 aborta a transacao inteira quando falta estoque.
    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then raise exception 'item de estoque nao encontrado: %', v_item_id; end if;

    insert into venda_itens
      (venda_id, item_id, quantidade, preco_unitario, desconto_unitario, custo_unitario)
    values
      (v_venda_id, v_item_id, v_qtd, v_preco, v_desconto, v_custo);

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id)
    values
      (v_item_id, 'venda', -v_qtd, v_saldo, v_usuario, v_venda_id);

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

  -- A comparacao e entre numeric, nao float: numeric(10,2) = numeric(10,2) e exato.
  if v_soma_pag <> v_liquido then
    raise exception 'pagamento nao fecha: soma % para um total de %', v_soma_pag, v_liquido;
  end if;

  update vendas
     set total_bruto = v_bruto, desconto_total = v_desc_tot, total_liquido = v_liquido
   where id = v_venda_id;

  return v_venda_id;
end $$;

revoke execute on function public.registrar_venda(jsonb, jsonb) from public, anon;
grant  execute on function public.registrar_venda(jsonb, jsonb) to authenticated, service_role;
```

- [ ] **Step 5: Apply and run the test**

Run: `npm run db:push && npm run test:db -- tests/integracao/fiado.test.ts`
Expected: PASS — 5 tests.

- [ ] **Step 6: Confirm the old sale tests still pass**

Run: `npm run test:db -- tests/integracao/vendas.test.ts`
Expected: FAIL — the existing tests still call the old two-argument shape. Update every `registrar_venda` call in `tests/integracao/vendas.test.ts`, replacing `p_forma_pagamento: 'pix'` with `p_pagamentos: [{ forma: 'pix', valor: <total liquido da venda> }]`, then re-run.
Expected after the edit: PASS.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations/*_fiado_rpc.sql tests/integracao/fiado.test.ts tests/integracao/setup.ts tests/integracao/vendas.test.ts
git commit -m "feat: registrar_venda aceita varias formas de pagamento"
```

---

### Task 5: `receber_pagamento_fiado`

**Files:**
- Modify: `supabase/migrations/<ts>_fiado_rpc.sql` (append — same migration, not yet released)
- Modify: `tests/integracao/fiado.test.ts`

**Interfaces:**
- Consumes: `public.pagamentos_fiado`, `public.venda_pagamentos` (Task 3).
- Produces: `public.receber_pagamento_fiado(p_cliente_id uuid, p_valor numeric, p_forma text, p_observacao text) returns uuid`.

- [ ] **Step 1: Write the failing test**

Append to `tests/integracao/fiado.test.ts`:

```typescript
describe('receber_pagamento_fiado', () => {
  async function clienteDevendo(valor: number) {
    const itemId = await itemComSaldo(valor, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: valor, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor, cliente_id: clienteId }],
    })
    return clienteId
  }

  async function saldo(clienteId: string) {
    const { data } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    return Number(data!.saldo)
  }

  it('abate a divida sem virar receita', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 40, p_forma: 'dinheiro', p_observacao: null,
    })
    expect(error).toBeNull()

    // O pagamento nao cria venda nova: a receita ja foi contada quando a peca
    // saiu. Escopado por cliente, nao por janela de tempo — a suite roda
    // varios testes em paralelo/sequencia e um `count` global pegaria vendas
    // de outros testes.
    const { count: pagamentosDeVenda } = await supabase
      .from('venda_pagamentos').select('*', { count: 'exact', head: true })
      .eq('cliente_id', clienteId).eq('forma', 'fiado')
    expect(pagamentosDeVenda).toBe(1) // so a venda original, nenhuma nova

    const { count: abatimentos } = await supabase
      .from('pagamentos_fiado').select('*', { count: 'exact', head: true })
      .eq('cliente_id', clienteId)
    expect(abatimentos).toBe(1) // o pagamento foi para a tabela certa
  })

  it('recusa pagamento maior que a divida', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 150, p_forma: 'pix', p_observacao: null,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('maior que a divida')
  })

  it('recusa valor zero', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 0, p_forma: 'pix', p_observacao: null,
    })
    expect(error).not.toBeNull()
  })

  it('recusa pagar fiado com fiado', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 10, p_forma: 'fiado', p_observacao: null,
    })
    expect(error).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:db -- tests/integracao/fiado.test.ts`
Expected: FAIL — `Could not find the function public.receber_pagamento_fiado`.

- [ ] **Step 3: Append the RPC to the same migration file**

```sql
-- O cliente volta e paga parte do que deve. Isto NAO e uma venda: a receita
-- ja foi reconhecida no dia em que a peca saiu da loja. Registrar como venda
-- contaria a mesma mercadoria duas vezes no faturamento do mes.
create or replace function public.receber_pagamento_fiado(
  p_cliente_id  uuid,
  p_valor       numeric,
  p_forma       text,
  p_observacao  text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_devido   numeric(10,2);
  v_pago     numeric(10,2);
  v_saldo    numeric(10,2);
  v_id       uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'valor invalido: %', p_valor; end if;
  if p_forma not in ('pix', 'dinheiro', 'cartao') then
    raise exception 'forma invalida para abater fiado: %', p_forma;
  end if;

  -- `for update` na linha do cliente: dois recebimentos simultaneos nao podem
  -- ambos ler o mesmo saldo e ambos passarem na checagem.
  perform 1 from clientes where id = p_cliente_id for update;
  if not found then raise exception 'cliente nao encontrado: %', p_cliente_id; end if;

  select coalesce(sum(vp.valor), 0) into v_devido
    from venda_pagamentos vp
    join vendas v on v.id = vp.venda_id
   where vp.cliente_id = p_cliente_id
     and vp.forma = 'fiado'
     and v.status = 'concluida';

  select coalesce(sum(valor), 0) into v_pago
    from pagamentos_fiado where cliente_id = p_cliente_id;

  v_saldo := v_devido - v_pago;

  if p_valor > v_saldo then
    raise exception 'pagamento de % maior que a divida de %', p_valor, v_saldo;
  end if;

  insert into pagamentos_fiado (cliente_id, valor, forma, observacao, usuario_id)
  values (p_cliente_id, p_valor, p_forma, nullif(trim(coalesce(p_observacao, '')), ''), v_usuario)
  returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) from public, anon;
grant  execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) to authenticated, service_role;
```

- [ ] **Step 4: Apply and run**

Run: `npm run db:push && npm run test:db -- tests/integracao/fiado.test.ts`
Expected: the `receber_pagamento_fiado` tests still FAIL on `vw_saldo_cliente` not existing — that view is Task 6. The two tests that do not read the view (`recusa pagamento maior que a divida`, `recusa valor zero`, `recusa pagar fiado com fiado`) must PASS now.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_fiado_rpc.sql tests/integracao/fiado.test.ts
git commit -m "feat: rpc para receber pagamento de fiado"
```

---

### Task 6: Balance and cash-drawer views

The customer's balance is derived, never stored. A stored counter would drift the first time a fiado sale is reversed.

**Files:**
- Create: `supabase/migrations/<ts>_fiado_views.sql` (generate with `npx supabase migration new fiado_views`)
- Modify: `tests/integracao/fiado.test.ts`

**Interfaces:**
- Consumes: `public.clientes`, `public.venda_pagamentos`, `public.pagamentos_fiado` (Task 3).
- Produces:
  - `public.vw_saldo_cliente (id, nome, telefone, devido, pago, saldo, desde)`
  - `public.vw_pagamentos_mes (mes, forma, origem, no_caixa, total)` — `origem` is `venda` or `abate_fiado`; `no_caixa` is false only for the fiado line of a sale

- [ ] **Step 1: Write the failing test**

Append to `tests/integracao/fiado.test.ts`:

```typescript
describe('vw_saldo_cliente', () => {
  it('mostra saldo zero para cliente que nunca levou fiado', async () => {
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    const { data } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(data!.saldo)).toBe(0)
  })

  it('soma o fiado e abate os pagamentos', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    })
    await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 40, p_forma: 'dinheiro', p_observacao: null,
    })

    const { data } = await supabase
      .from('vw_saldo_cliente').select('devido, pago, saldo').eq('id', clienteId).single()
    expect(Number(data!.devido)).toBe(100)
    expect(Number(data!.pago)).toBe(40)
    expect(Number(data!.saldo)).toBe(60)
  })

  it('fiado aparece na view de pagamentos como qualquer outra forma', async () => {
    const itemId = await itemComSaldo(150, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 150, desconto_unitario: 0 }],
      p_pagamentos: [
        { forma: 'dinheiro', valor: 50 },
        { forma: 'fiado', valor: 100, cliente_id: clienteId },
      ],
    })

    const { data } = await supabase
      .from('vw_pagamentos_mes').select('forma, origem, no_caixa, total').eq('origem', 'venda')

    const formas = new Set((data ?? []).map((r) => r.forma))
    // Fiado nao some do relatorio: ele e uma forma de pagamento e aparece.
    expect(formas.has('fiado')).toBe(true)

    // O que o separa das outras e a coluna, nao a ausencia.
    const linhaFiado = (data ?? []).find((r) => r.forma === 'fiado')!
    expect(linhaFiado.no_caixa).toBe(false)
    const linhaDinheiro = (data ?? []).find((r) => r.forma === 'dinheiro')!
    expect(linhaDinheiro.no_caixa).toBe(true)
  })

  it('abate de fiado entra no caixa, marcado como abate e nao como venda', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    })
    await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 30, p_forma: 'dinheiro', p_observacao: null,
    })

    const { data } = await supabase
      .from('vw_pagamentos_mes').select('origem, no_caixa, total').eq('origem', 'abate_fiado')
    expect((data ?? []).length).toBeGreaterThan(0)
    expect(data!.every((r) => r.no_caixa === true)).toBe(true)
  })

  it('venda estornada cancela a divida que ela criou', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const { data: vendaId } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    })
    await supabase.rpc('estornar_venda', { p_venda_id: vendaId })

    const { data } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(data!.saldo)).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:db -- tests/integracao/fiado.test.ts`
Expected: FAIL — `relation "public.vw_saldo_cliente" does not exist`.

- [ ] **Step 3: Write the migration**

```sql
-- O saldo do cliente e DERIVADO, nunca guardado. Um contador guardado sairia
-- do lugar na primeira venda fiado estornada — e ninguem descobriria.
create or replace view public.vw_saldo_cliente
with (security_invoker = true) as
select
  c.id,
  c.nome,
  c.telefone,
  coalesce(d.devido, 0)                          as devido,
  coalesce(p.pago, 0)                            as pago,
  coalesce(d.devido, 0) - coalesce(p.pago, 0)    as saldo,
  d.desde
from public.clientes c
left join (
  select vp.cliente_id, sum(vp.valor) as devido, min(v.criado_em) as desde
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where vp.forma = 'fiado'
     and v.status = 'concluida'   -- estornada nao deve nada
   group by vp.cliente_id
) d on d.cliente_id = c.id
left join (
  select cliente_id, sum(valor) as pago
    from public.pagamentos_fiado
   group by cliente_id
) p on p.cliente_id = c.id;

-- Todo pagamento do mes, por forma. Fiado E uma forma de pagamento como as
-- outras e aparece aqui normalmente — o que muda e a coluna `no_caixa`.
--
-- A separacao e uma COLUNA, nao uma linha faltando. Omitir o fiado da view
-- faria ele sumir do relatorio sem ninguem perceber que sumiu; com a coluna,
-- quem le escolhe somar tudo (quanto se vendeu por forma) ou so `no_caixa`
-- (quanto tem na gaveta) — e ve as duas coisas.
create or replace view public.vw_pagamentos_mes
with (security_invoker = true) as
select mes, forma, origem, no_caixa, sum(valor) as total
from (
  -- pago no ato da venda — inclusive o fiado, que e o que ficou devendo
  select date_trunc('month', v.criado_em at time zone 'America/Sao_Paulo') as mes,
         vp.forma,
         'venda'::text        as origem,
         (vp.forma <> 'fiado') as no_caixa,
         vp.valor
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where v.status = 'concluida'
  union all
  -- fiado recebido depois: entra no caixa no mes em que foi recebido, nunca
  -- no mes da venda. Nao e receita nova — a receita ja foi contada la atras.
  select date_trunc('month', pf.criado_em at time zone 'America/Sao_Paulo'),
         pf.forma,
         'abate_fiado'::text,
         true,
         pf.valor
    from public.pagamentos_fiado pf
) t
group by mes, forma, origem, no_caixa;

-- O role anonimo nao tem o que fazer com divida de cliente nem com caixa.
revoke select on public.vw_saldo_cliente, public.vw_pagamentos_mes from anon;
```

- [ ] **Step 4: Apply and run the whole fiado suite**

Run: `npm run db:push && npm run test:db -- tests/integracao/fiado.test.ts`
Expected: PASS — all 14 tests, including the two from Task 5 that were waiting on the view.

- [ ] **Step 5: Verify `anon` is blocked**

Run:
```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
(async()=>{
  for (const v of ['vw_saldo_cliente','vw_pagamentos_mes']) {
    const {error}=await s.from(v).select('*').limit(1);
    console.log(v, error ? 'BLOQUEADO '+error.code : 'EXPOSTO — CORRIGIR');
  }
})();
"
```
Expected: both print `BLOQUEADO 42501`.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/*_fiado_views.sql tests/integracao/fiado.test.ts
git commit -m "feat: views de saldo do cliente e de pagamentos do mes"
```

---

### Task 7: Customer actions

**Files:**
- Create: `src/actions/clientes.ts`

**Interfaces:**
- Consumes: `criarClienteServidor` from `@/lib/supabase/server`; view `vw_saldo_cliente` (Task 6).
- Produces:
  - `type ClienteBusca = { id: string; nome: string; telefone: string | null; saldo: number }`
  - `buscarClientes(termo: string): Promise<ClienteBusca[]>`
  - `criarCliente(nome: string, telefone: string): Promise<{ erro?: string; clienteId?: string }>`

- [ ] **Step 1: Write the implementation**

```typescript
// src/actions/clientes.ts
'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { normalizar } from '@/lib/texto'

export type ClienteBusca = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
}

/**
 * Busca por nome, já com o saldo devedor junto — a tela F2 mostra "deve 40,00"
 * ao lado de cada resultado, para não escolher a pessoa errada.
 */
export async function buscarClientes(termo: string): Promise<ClienteBusca[]> {
  const limpo = termo.trim()
  if (limpo.length < 2) return []

  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_saldo_cliente')
    .select('id, nome, telefone, saldo')
    .ilike('nome', `%${limpo}%`)
    .order('nome')
    .limit(20)

  if (error) {
    console.error('buscarClientes:', error.message)
    return []
  }

  return (data ?? []).map((c) => ({
    id: c.id as string,
    nome: c.nome as string,
    telefone: (c.telefone as string | null) ?? null,
    saldo: Number(c.saldo),
  }))
}

export async function criarCliente(
  nome: string,
  telefone: string,
): Promise<{ erro?: string; clienteId?: string }> {
  const nomeLimpo = nome.trim()
  if (nomeLimpo.length < 2) return { erro: 'Escreva o nome da pessoa.' }

  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: 'Sessão expirada. Entre de novo.' }

  const { data, error } = await supabase
    .from('clientes')
    .insert({
      nome: nomeLimpo,
      telefone: telefone.trim() || null,
      criado_por: user.id,
    })
    .select('id')
    .single()

  if (error) {
    console.error('criarCliente:', error.code, error.message)
    // 23505 = unique_violation no índice sobre normalizar(nome). Não é erro do
    // funcionário: alguém com esse nome já existe, e usar o cadastro existente
    // é justamente o que impede a dívida de rachar em dois.
    if (error.code === '23505') {
      return { erro: `Já existe um cadastro com o nome “${nomeLimpo}”. Busque por ele.` }
    }
    return { erro: 'Não foi possível cadastrar o cliente.' }
  }

  revalidatePath('/fiado')
  return { clienteId: data!.id as string }
}
```

`normalizar` is imported but unused if the unique index does all the work — remove the import if the linter flags it; the index in Task 3 is what enforces uniqueness, and doing it in TypeScript too would be a second source of truth.

- [ ] **Step 2: Verify it type-checks and builds**

Run: `npx tsc --noEmit && npm run lint`
Expected: no errors. If `normalizar` is reported as unused, delete that import line and re-run.

- [ ] **Step 3: Commit**

```bash
git add src/actions/clientes.ts
git commit -m "feat: actions de busca e cadastro de cliente"
```

---

### Task 8: Fiado actions

**Files:**
- Create: `src/actions/fiado.ts`

**Interfaces:**
- Consumes: views `vw_saldo_cliente` (Task 6); RPC `receber_pagamento_fiado` (Task 5); `dataNaLoja` from `@/lib/data`.
- Produces:
  - `type Devedor = { id: string; nome: string; telefone: string | null; saldo: number; desde: string | null; dias: number }`
  - `type LancamentoFiado = { data: string; descricao: string; detalhe: string; valor: number; abate: boolean }`
  - `listarDevedores(): Promise<Devedor[]>`
  - `extratoDoCliente(clienteId: string): Promise<LancamentoFiado[]>`
  - `receberPagamento(clienteId: string, valor: number, forma: 'pix' | 'dinheiro' | 'cartao', observacao: string): Promise<{ erro?: string }>`

- [ ] **Step 1: Write the implementation**

```typescript
// src/actions/fiado.ts
'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { dataNaLoja } from '@/lib/data'

export type Devedor = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
  desde: string | null
  dias: number
}

/**
 * Quem está devendo, da dívida MAIS ANTIGA para a mais nova — não da maior
 * para a menor. Dívida velha é a que costuma virar prejuízo.
 */
export async function listarDevedores(): Promise<Devedor[]> {
  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('vw_saldo_cliente')
    .select('id, nome, telefone, saldo, desde')
    .gt('saldo', 0)
    .order('desde', { ascending: true })

  if (error) {
    console.error('listarDevedores:', error.message)
    return []
  }

  const hoje = Date.now()
  return (data ?? []).map((c) => {
    const desde = (c.desde as string | null) ?? null
    return {
      id: c.id as string,
      nome: c.nome as string,
      telefone: (c.telefone as string | null) ?? null,
      saldo: Number(c.saldo),
      desde: desde ? dataNaLoja(new Date(desde)) : null,
      dias: desde ? Math.floor((hoje - new Date(desde).getTime()) / 86_400_000) : 0,
    }
  })
}

export type LancamentoFiado = {
  data: string
  descricao: string
  detalhe: string
  valor: number
  /** true = pagamento (abate a dívida); false = compra (soma). */
  abate: boolean
}

export async function extratoDoCliente(clienteId: string): Promise<LancamentoFiado[]> {
  const supabase = await criarClienteServidor()

  const [compras, pagamentos] = await Promise.all([
    supabase
      .from('venda_pagamentos')
      .select(`
        valor,
        vendas!inner(
          criado_em, status,
          venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
        )
      `)
      .eq('cliente_id', clienteId)
      .eq('forma', 'fiado')
      .eq('vendas.status', 'concluida'),
    supabase
      .from('pagamentos_fiado')
      .select('valor, forma, criado_em, observacao')
      .eq('cliente_id', clienteId),
  ])

  if (compras.error) console.error('extratoDoCliente/compras:', compras.error.message)
  if (pagamentos.error) console.error('extratoDoCliente/pagamentos:', pagamentos.error.message)

  type CompraBruta = {
    valor: number
    vendas: {
      criado_em: string
      venda_itens: {
        quantidade: number
        itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
      }[]
    }
  }

  const linhas: (LancamentoFiado & { ordem: number })[] = []

  for (const c of ((compras.data ?? []) as unknown as CompraBruta[])) {
    const pecas = c.vendas.venda_itens
      .map((i) =>
        `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
      )
      .join(', ')
    linhas.push({
      ordem: new Date(c.vendas.criado_em).getTime(),
      data: dataNaLoja(new Date(c.vendas.criado_em)),
      descricao: 'Levou fiado',
      detalhe: pecas,
      valor: Number(c.valor),
      abate: false,
    })
  }

  for (const p of (pagamentos.data ?? [])) {
    linhas.push({
      ordem: new Date(p.criado_em as string).getTime(),
      data: dataNaLoja(new Date(p.criado_em as string)),
      descricao: `Pagou em ${p.forma}`,
      detalhe: (p.observacao as string | null) ?? 'abateu da dívida',
      valor: Number(p.valor),
      abate: true,
    })
  }

  // Mais recente primeiro: é o que a pessoa no balcão quer conferir.
  linhas.sort((a, b) => b.ordem - a.ordem)
  return linhas.map((l) => ({ data: l.data, descricao: l.descricao, detalhe: l.detalhe, valor: l.valor, abate: l.abate }))
}

export async function receberPagamento(
  clienteId: string,
  valor: number,
  forma: 'pix' | 'dinheiro' | 'cartao',
  observacao: string,
): Promise<{ erro?: string }> {
  if (!(valor > 0)) return { erro: 'Digite quanto a pessoa está pagando.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('receber_pagamento_fiado', {
    p_cliente_id: clienteId,
    p_valor: valor,
    p_forma: forma,
    p_observacao: observacao.trim() || null,
  })

  if (error) {
    console.error('receberPagamento:', error.message)
    return {
      erro: error.message.includes('maior que a divida')
        ? 'O valor é maior do que a pessoa deve. Confira o saldo.'
        : 'Não foi possível registrar o pagamento.',
    }
  }

  revalidatePath('/fiado')
  revalidatePath(`/fiado/${clienteId}`)
  revalidatePath('/')
  return {}
}
```

- [ ] **Step 2: Verify it type-checks**

Run: `npx tsc --noEmit && npm run lint`
Expected: no errors. The Supabase nested-select typing is loose; the `as unknown as CompraBruta[]` cast is the same pattern `listarVendasDoDia` already uses in `src/actions/vendas.ts`.

- [ ] **Step 3: Commit**

```bash
git add src/actions/fiado.ts
git commit -m "feat: actions de fiado — devedores, extrato e recebimento"
```

---

### Task 9: Update the sale action to carry payments

**Files:**
- Modify: `src/actions/vendas.ts` (`finalizarVenda`, `FormaPagamento`, `listarVendasDoDia`)

**Interfaces:**
- Consumes: `validarRateio`, `Pagamento`, `FormaPagamento` from `@/lib/pagamentos` (Task 1); `registrar_venda(jsonb, jsonb)` (Task 4).
- Produces: `finalizarVenda(itens: ItemCarrinho[], pagamentos: Pagamento[])` — **breaking change** for any caller.

- [ ] **Step 1: Rewrite `finalizarVenda`**

In `src/actions/vendas.ts`, delete the local `export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao'` and replace the import block and `finalizarVenda` with:

```typescript
import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { inicioDoDiaNaLoja, horaNaLoja } from '@/lib/data'
import { validarRateio, type Pagamento } from '@/lib/pagamentos'

export type { FormaPagamento, Pagamento } from '@/lib/pagamentos'

export type ItemCarrinho = {
  itemId: string
  rotulo: string
  preco: number
  quantidade: number
  desconto: number
}

export async function finalizarVenda(
  itens: ItemCarrinho[],
  pagamentos: Pagamento[],
): Promise<{ erro?: string; vendaId?: string }> {
  if (itens.length === 0) return { erro: 'Adicione ao menos uma peça.' }

  // O mesmo cálculo que a RPC refaz no banco. Validar aqui é o que dá a
  // mensagem boa ("falta R$ 89,90") em vez do erro cru do Postgres.
  const totalLiquido = itens.reduce((acc, i) => acc + (i.preco - i.desconto) * i.quantidade, 0)
  const rateio = validarRateio(totalLiquido, pagamentos)
  if (!rateio.ok) return { erro: rateio.erro }

  const supabase = await criarClienteServidor()

  const { data, error } = await supabase.rpc('registrar_venda', {
    p_itens: itens.map((i) => ({
      item_id: i.itemId,
      quantidade: i.quantidade,
      preco_unitario: i.preco,
      desconto_unitario: i.desconto,
    })),
    p_pagamentos: pagamentos.map((p) => ({
      forma: p.forma,
      valor: p.valor,
      cliente_id: p.clienteId ?? null,
    })),
  })

  if (error) {
    console.error('finalizarVenda:', error.code, error.message)
    // 23514 = check_violation. O CHECK saldo >= 0 é a única constraint que uma
    // venda normal alcança, e o código é confiável onde o texto da mensagem não é.
    const semEstoque = error.code === '23514' || error.message.includes('saldo')
    return {
      erro: semEstoque
        ? 'Estoque insuficiente para esta venda.'
        : 'Não foi possível registrar a venda.',
    }
  }

  revalidatePath('/')
  revalidatePath('/estoque')
  revalidatePath('/historico')
  revalidatePath('/fiado')
  return { vendaId: data as string }
}
```

- [ ] **Step 2: Fix `listarVendasDoDia`**

`vendas.forma_pagamento` no longer exists, so the select breaks. Replace the query and the mapping:

```typescript
export type VendaDoDia = {
  id: string
  hora: string
  total: number
  desconto: number
  /** Uma venda pode ter mais de uma: "dinheiro + fiado". */
  formasPagamento: string[]
  status: string
  itens: string[]
}

export async function listarVendasDoDia(): Promise<VendaDoDia[]> {
  const supabase = await criarClienteServidor()

  const { data, error } = await supabase
    .from('vendas')
    .select(`
      id, criado_em, total_liquido, desconto_total, status,
      venda_pagamentos(forma, valor),
      venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
    `)
    .gte('criado_em', inicioDoDiaNaLoja())
    .order('criado_em', { ascending: false })

  if (error) console.error('listarVendasDoDia:', error.message)

  type Bruto = {
    id: string; criado_em: string; total_liquido: number; desconto_total: number
    status: string
    venda_pagamentos: { forma: string; valor: number }[]
    venda_itens: {
      quantidade: number
      itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
    }[]
  }

  return ((data ?? []) as unknown as Bruto[]).map((v) => ({
    id: v.id,
    hora: horaNaLoja(v.criado_em),
    total: Number(v.total_liquido),
    desconto: Number(v.desconto_total),
    formasPagamento: v.venda_pagamentos.map((p) => p.forma),
    status: v.status,
    itens: v.venda_itens.map((i) =>
      `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
    ),
  }))
}
```

- [ ] **Step 3: Verify the build**

Run: `npx tsc --noEmit && npm run build`
Expected: build succeeds. Any remaining `formaPagamento` reference is a caller that must be updated — fix it, do not cast it away.

- [ ] **Step 4: Commit**

```bash
git add src/actions/vendas.ts
git commit -m "feat: finalizarVenda aceita rateio de pagamento"
```

---

### Task 10: Full-run verification

**Files:**
- Modify: none — this task only runs and inspects.

**Interfaces:**
- Consumes: everything from Tasks 1–9.
- Produces: a verified, working system.

- [ ] **Step 1: Run the whole test suite**

Run: `npm test && npm run test:db`
Expected: all unit tests pass (79 existing + 20 new) and all integration tests pass (21 existing + 14 new). Any failure here is a real regression — fix it before continuing.

- [ ] **Step 2: Verify the build**

Run: `npm run build`
Expected: `Compiled successfully`.

- [ ] **Step 3: Prove the accounting invariant end to end**

This is the check that matters most: a fiado sale must count as revenue but not as cash.

Run:
```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
(async()=>{
  await s.auth.signInWithPassword({email:process.env.TESTE_EMAIL,password:process.env.TESTE_SENHA});

  const {data:receita}=await s.from('vw_vendas_mes').select('mes, receita_liquida');
  const {data:pags}=await s.from('vw_pagamentos_mes').select('forma, no_caixa, total');
  const {data:devendo}=await s.from('vw_saldo_cliente').select('saldo').gt('saldo',0);

  const totalReceita=(receita??[]).reduce((a,r)=>a+Number(r.receita_liquida),0);
  const totalCaixa=(pags??[]).filter(r=>r.no_caixa).reduce((a,r)=>a+Number(r.total),0);
  const totalDivida=(devendo??[]).reduce((a,r)=>a+Number(r.saldo),0);

  console.log('receita reconhecida .... R\$', totalReceita.toFixed(2));
  console.log('entrou no caixa ........ R\$', totalCaixa.toFixed(2));
  console.log('ainda a receber ........ R\$', totalDivida.toFixed(2));
  const diff = Math.abs(totalReceita - (totalCaixa + totalDivida));
  console.log(diff < 0.01 ? 'OK: receita = caixa + a receber' : 'DIVERGENCIA de R\$ '+diff.toFixed(2));
})();
"
```
Expected: `OK: receita = caixa + a receber`. A divergence here means a fiado payment is being double-counted or lost — do not proceed until it balances.

- [ ] **Step 4: Confirm no test rubbish was left in the store's database**

Run:
```bash
npx dotenv -e .env.local -- node -e "
const {createClient}=require('@supabase/supabase-js');
const s=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
(async()=>{
  await s.auth.signInWithPassword({email:process.env.TESTE_EMAIL,password:process.env.TESTE_SENHA});
  const {data}=await s.from('clientes').select('nome').ilike('nome','ClienteTeste%');
  console.log('clientes de teste esquecidos:', (data??[]).length);
})();
"
```
Expected: `0`. Anything else means `limparRegistro` is not reaching customers — fix Task 4 Step 1 before finishing.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: verificacao completa do fiado"
```

---

## What this phase deliberately does not do

- **No instalments with due dates.** The owner chose an open balance on 2026-08-17: the customer pays what they can, when they can. Adding due dates later means a new table, not a rewrite of this one.
- **No credit limit or blocking.** The system shows what someone already owes and lets the person at the counter decide. Whether a warning threshold is wanted is an open question in the prototype's closing section.
- **No overpayment as credit.** `receber_pagamento_fiado` rejects a payment larger than the balance rather than creating a positive balance. A store gives change; it does not hold deposits.
- **No screens.** This plan delivers the database and the server actions. Screens `F1`–`F4` belong to the frontend phase, which consumes the interfaces produced here.
- **No customer merge.** The unique index on `normalizar(nome)` prevents the duplicate at the source. If two records ever do need joining, that is the same problem `D5` solves for brands and can borrow its approach.
