# Vitrine Modas — Core Implementation Plan (Phases 0–2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a phone-first inventory system the store can actually operate with — initial stock loaded by physical count, sales deducting stock in three taps, reversals and adjustments logged — without the invoice reader, which is a later plan.

**Architecture:** Next.js App Router with Server Actions calling Supabase. Every operation that changes a balance runs inside a Postgres function (RPC) so the balance update and its ledger row are one atomic statement — Server Actions cannot span a transaction across separate Supabase calls, and a half-applied sale is the one bug this system must never have. Pure logic (text normalisation, fuzzy matching, price computation) lives in framework-free modules under `src/lib/` and is unit-tested without a database.

**Tech Stack:** Next.js 16 · React 19 · TypeScript · Tailwind CSS v4 · Supabase (Postgres + Auth) · Vitest · Netlify

**Spec:** `docs/superpowers/specs/2026-08-16-vitrine-modas-inventory-design.md`

## Global Constraints

- **Node.js ≥ 20.9.0** and **TypeScript ≥ 5.1** — hard floors for Next.js 16.
- **React 19**. Turbopack is the default for both `next dev` and `next build`; do not add a custom webpack config.
- **Language:** all UI copy, table names, column names and function names in **Portuguese (pt-BR)**. Code identifiers in `src/lib/` follow the same convention for domain terms (`preco`, `saldo`, `marca`).
- **Money is `numeric`, never float.** `numeric(10,2)` for prices, `numeric(10,3)` for unit costs (invoices carry three decimals).
- **Never run `git commit` without the owner's explicit request.** Commit steps below mark *where* a commit belongs; the owner triggers it. Same for `git push`.
- **RLS is enabled on every table** with a single policy: `authenticated` may do everything, `anon` may do nothing.
- **No secrets in client code.** Only `NEXT_PUBLIC_*` variables reach the browser.
- Phases 3 and 4 of the spec (invoice reading, reports, PWA) are **out of scope** for this plan.

---

## File Structure

```
vitrine-modas/
├── supabase/
│   ├── config.toml                        # created by `supabase init`
│   └── migrations/
│       ├── <ts>_schema.sql                # 8 tables, indexes, normalisation helper
│       ├── <ts>_rls.sql                   # RLS policies + new-user trigger
│       ├── <ts>_rpc.sql                   # transactional functions
│       └── <ts>_seed_tipos.sql            # garment type dictionary
├── src/
│   ├── app/
│   │   ├── layout.tsx                     # root shell
│   │   ├── globals.css                    # Tailwind entry
│   │   ├── login/page.tsx                 # unauthenticated
│   │   └── (app)/
│   │       ├── layout.tsx                 # authenticated shell + nav
│   │       ├── page.tsx                   # SALE — the home screen
│   │       ├── TelaVenda.tsx              # sale client component
│   │       ├── estoque/page.tsx           # stock list
│   │       ├── estoque/ListaEstoque.tsx   # list + adjustment panel
│   │       ├── estoque/novo/page.tsx      # manual entry, bulk mode
│   │       ├── estoque/novo/FormularioEntrada.tsx
│   │       ├── historico/page.tsx         # day close
│   │       └── historico/ListaVendas.tsx  # sales + reversal
│   ├── actions/
│   │   ├── auth.ts                        # login / logout
│   │   ├── catalogo.ts                    # brands, garment types
│   │   ├── estoque.ts                     # stock lines, entries, adjustment
│   │   └── vendas.ts                      # sale, reversal
│   ├── lib/
│   │   ├── supabase/{client,server,middleware}.ts
│   │   ├── texto.ts                       # normalisation + edit distance
│   │   ├── preco.ts                       # margin + rounding
│   │   └── tamanhos.ts                    # size vocabulary
│   └── components/
│       └── MarcaInput.tsx                 # typo-guarded brand field
├── tests/
│   ├── unit/{texto,preco,tamanhos}.test.ts
│   └── integracao/{estoque,vendas}.test.ts
├── middleware.ts
├── vitest.config.ts
├── postcss.config.mjs
├── netlify.toml
└── .env.example
```

Split rationale: `src/lib/` holds everything testable without a database, which is where the subtle bugs live (rounding, accent-insensitive matching, size parsing). `src/actions/` is the only place that talks to Supabase from the server. Components stay dumb.

---

# PHASE 0 — Foundation

### Task 1: Scaffold the project and the test runner

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `src/app/{layout.tsx,page.tsx,globals.css}`
- Create: `vitest.config.ts`
- Test: `tests/unit/smoke.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: a runnable Next.js app and `npm test` running Vitest

- [ ] **Step 1: Verify the Node version**

```bash
node --version
```
Expected: `v20.9.0` or higher. If lower, stop — Next.js 16 will not run.

- [ ] **Step 2: Scaffold the app**

```bash
cd C:/Dev/vitrine-modas
npx create-next-app@latest . --ts --app --tailwind --eslint --src-dir --import-alias "@/*" --no-turbopack-flag --use-npm
```
If the CLI rejects a non-empty directory because of `docs/`, scaffold into a temp folder and move the files in, keeping `docs/` intact.

- [ ] **Step 3: Confirm the framework versions**

```bash
npm ls next react typescript
```
Expected: `next@16.x`, `react@19.x`, `typescript@5.x`. Anything lower is a scaffold failure — fix before continuing.

- [ ] **Step 4: Confirm Tailwind v4 wiring**

`postcss.config.mjs` must read:
```javascript
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
```
and `src/app/globals.css` must begin with:
```css
@import "tailwindcss";
```
If `create-next-app` produced the v3 layout (`tailwind.config.js` + `@tailwind base;`), install v4 explicitly:
```bash
npm install tailwindcss @tailwindcss/postcss postcss
```
and rewrite both files as above.

- [ ] **Step 5: Install Vitest**

```bash
npm install -D vitest @vitejs/plugin-react jsdom
```

- [ ] **Step 6: Write `vitest.config.ts`**

```typescript
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/integracao/**'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
})
```

Integration tests are excluded from the default run because they need database credentials; Task 10 gives them their own script.

- [ ] **Step 7: Add the test scripts to `package.json`**

```json
"scripts": {
  "dev": "next dev",
  "build": "next build",
  "start": "next start",
  "test": "vitest run",
  "test:watch": "vitest"
}
```

- [ ] **Step 8: Write the failing smoke test**

```typescript
// tests/unit/smoke.test.ts
import { describe, it, expect } from 'vitest'

describe('ambiente de teste', () => {
  it('executa e resolve o alias @', async () => {
    expect(1 + 1).toBe(2)
  })
})
```

- [ ] **Step 9: Run it**

Run: `npm test`
Expected: PASS, 1 test.

- [ ] **Step 10: Run the dev server once**

Run: `npm run dev`
Expected: server starts, `http://localhost:3000` renders the default page. Stop it with Ctrl+C.

- [ ] **Step 11: Commit point** *(owner triggers)*

```bash
git init
git add -A
git commit -m "chore: scaffold Next.js 16 + Tailwind v4 + Vitest"
```

---

### Task 2: Database schema

**Files:**
- Create: `supabase/migrations/<timestamp>_schema.sql`
- Create: `.env.example`

**Interfaces:**
- Produces: tables `profiles`, `marcas`, `tipos_peca`, `itens_estoque`, `vendas`, `venda_itens`, `movimentos_estoque`, `configuracoes`; SQL function `public.normalizar(text) -> text`

- [ ] **Step 1: Create the Supabase project**

In the Supabase dashboard, create a project in the closest region (South America / São Paulo). Save the project ref, the database password, the project URL and both API keys.

- [ ] **Step 2: Initialise the CLI and link**

```bash
npm install -D supabase
npx supabase init
npx supabase link --project-ref <PROJECT_REF>
```
The password is prompted. `link` does not require Docker.

- [ ] **Step 3: Create the migration file**

```bash
npx supabase migration new schema
```
This creates `supabase/migrations/<timestamp>_schema.sql`.

- [ ] **Step 4: Write the schema**

```sql
-- Accent-insensitive normalisation, used by generated columns.
create extension if not exists unaccent;

-- unaccent() is STABLE, which generated columns reject. This wrapper pins the
-- dictionary so the result is genuinely immutable.
create or replace function public.immutable_unaccent(text)
returns text language sql immutable strict parallel safe as
$$ select public.unaccent('public.unaccent', $1) $$;

create or replace function public.normalizar(txt text)
returns text language sql immutable parallel safe as
$$ select upper(trim(regexp_replace(public.immutable_unaccent(coalesce(txt, '')), '\s+', ' ', 'g'))) $$;

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nome       text not null,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

create table public.marcas (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  nome_normalizado  text generated always as (public.normalizar(nome)) stored,
  cnpj_emitente     text,
  criado_em         timestamptz not null default now()
);
create unique index marcas_nome_norm_uidx on public.marcas (nome_normalizado);
create unique index marcas_cnpj_uidx on public.marcas (cnpj_emitente) where cnpj_emitente is not null;

create table public.tipos_peca (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  nome_normalizado  text generated always as (public.normalizar(nome)) stored,
  aliases           text[] not null default '{}',
  criado_em         timestamptz not null default now()
);
create unique index tipos_peca_nome_norm_uidx on public.tipos_peca (nome_normalizado);
create index tipos_peca_aliases_gidx on public.tipos_peca using gin (aliases);

create table public.itens_estoque (
  id                uuid primary key default gen_random_uuid(),
  marca_id          uuid not null references public.marcas(id),
  tipo_id           uuid not null references public.tipos_peca(id),
  tamanho           text,
  pendente_tamanho  boolean not null default false,
  preco_venda       numeric(10,2) not null check (preco_venda > 0),
  custo_medio       numeric(10,3),
  saldo             integer not null default 0 check (saldo >= 0),
  ativo             boolean not null default true,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);

-- NULLS NOT DISTINCT: without it two pending-size lines of the same
-- brand/type/price would both be accepted, silently splitting one product.
create unique index itens_estoque_chave_uidx
  on public.itens_estoque (marca_id, tipo_id, tamanho, preco_venda) nulls not distinct;
create index itens_estoque_busca_idx on public.itens_estoque (marca_id, tamanho) where ativo and saldo > 0;

create table public.vendas (
  id               uuid primary key default gen_random_uuid(),
  criado_em        timestamptz not null default now(),
  usuario_id       uuid not null references public.profiles(id),
  total_bruto      numeric(10,2) not null default 0,
  desconto_total   numeric(10,2) not null default 0,
  total_liquido    numeric(10,2) not null default 0,
  forma_pagamento  text not null check (forma_pagamento in ('pix', 'dinheiro', 'cartao')),
  status           text not null default 'concluida' check (status in ('concluida', 'estornada')),
  estornada_em     timestamptz,
  estornada_por    uuid references public.profiles(id)
);
create index vendas_dia_idx on public.vendas (criado_em desc);

create table public.venda_itens (
  id                 uuid primary key default gen_random_uuid(),
  venda_id           uuid not null references public.vendas(id) on delete cascade,
  item_id            uuid not null references public.itens_estoque(id),
  quantidade         integer not null check (quantidade > 0),
  preco_unitario     numeric(10,2) not null,
  desconto_unitario  numeric(10,2) not null default 0,
  custo_unitario     numeric(10,3)
);
create index venda_itens_venda_idx on public.venda_itens (venda_id);

create table public.movimentos_estoque (
  id                uuid primary key default gen_random_uuid(),
  item_id           uuid not null references public.itens_estoque(id),
  tipo              text not null check (tipo in
                      ('inventario_inicial', 'entrada_nf', 'entrada_manual', 'venda', 'estorno', 'ajuste')),
  quantidade        integer not null check (quantidade <> 0),
  saldo_apos        integer not null,
  usuario_id        uuid not null references public.profiles(id),
  venda_id          uuid references public.vendas(id),
  descricao_origem  text,
  nf_chave          text,
  motivo            text,
  criado_em         timestamptz not null default now()
);
create index movimentos_item_idx on public.movimentos_estoque (item_id, criado_em desc);
create index movimentos_nf_idx on public.movimentos_estoque (nf_chave) where nf_chave is not null;

-- Single-row table: the `id boolean primary key check (id)` trick makes a
-- second row impossible.
create table public.configuracoes (
  id              boolean primary key default true check (id),
  margem_padrao   numeric(6,2) not null default 120,
  arredondamento  text not null default 'centavo_90'
                  check (arredondamento in ('nenhum', 'centavo_90', 'inteiro')),
  atualizado_em   timestamptz not null default now()
);
insert into public.configuracoes (id) values (true);
```

- [ ] **Step 5: Push the migration**

```bash
npx supabase db push --linked
```
Expected: `Finished supabase db push.` with the migration listed.

- [ ] **Step 6: Verify the constraint that matters most**

In the Supabase SQL editor, run:
```sql
select public.normalizar('  Camisêta   Silk ');
```
Expected: `CAMISETA SILK` — uppercase, unaccented, whitespace collapsed. If this errors, the `immutable_unaccent` wrapper did not apply.

- [ ] **Step 7: Write `.env.example`**

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable key>
SUPABASE_SERVICE_ROLE_KEY=<secret key — server only, never NEXT_PUBLIC>
```
Copy it to `.env.local` with the real values. Confirm `.env.local` is in `.gitignore`.

- [ ] **Step 8: Commit point** *(owner triggers)*

```bash
git add supabase .env.example
git commit -m "feat: database schema"
```

---

### Task 3: RLS policies and the new-user trigger

**Files:**
- Create: `supabase/migrations/<timestamp>_rls.sql`

**Interfaces:**
- Produces: RLS enabled on all eight tables; trigger `on_auth_user_created` creating a `profiles` row automatically

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new rls
```

- [ ] **Step 2: Write the policies**

```sql
alter table public.profiles            enable row level security;
alter table public.marcas              enable row level security;
alter table public.tipos_peca          enable row level security;
alter table public.itens_estoque       enable row level security;
alter table public.vendas              enable row level security;
alter table public.venda_itens         enable row level security;
alter table public.movimentos_estoque  enable row level security;
alter table public.configuracoes       enable row level security;

-- Every employee has identical permissions (design decision); accountability
-- comes from movimentos_estoque.usuario_id, not from role restrictions.
-- What RLS buys here is blocking the unauthenticated internet entirely.
create policy "autenticado_tudo" on public.profiles           for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.marcas             for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.tipos_peca         for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.itens_estoque      for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.vendas             for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.venda_itens        for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.movimentos_estoque for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.configuracoes      for all to authenticated using (true) with check (true);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nome)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
```

- [ ] **Step 3: Push**

```bash
npx supabase db push --linked
```

- [ ] **Step 4: Create the store account and the test account, then verify the trigger**

In the dashboard, Authentication → Add user, both with "Auto Confirm User" enabled:

1. **The store account** — the single shared credential every employee uses. Give it a real address the owner controls (password resets land there).
2. **`teste@vitrine.local`** — used only by the integration suite, never by a person. It exists so tests never touch the account the store operates on.

Then run in the SQL editor:
```sql
select id, nome from public.profiles;
```
Expected: two rows, names derived from the e-mail prefixes. If empty, the trigger failed — check the Postgres logs before continuing.

- [ ] **Step 5: Verify anonymous access is blocked**

```bash
curl "https://<ref>.supabase.co/rest/v1/marcas" -H "apikey: <anon key>"
```
Expected: an empty array `[]` — RLS is filtering, not erroring. Then confirm a write is refused:
```bash
curl -X POST "https://<ref>.supabase.co/rest/v1/marcas" \
  -H "apikey: <anon key>" -H "Content-Type: application/json" \
  -d '{"nome":"Invasor"}'
```
Expected: HTTP 401/403 with a row-level security message.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add supabase
git commit -m "feat: RLS policies and profile trigger"
```

---

### Task 4: Supabase clients and deploy pipeline

**Files:**
- Create: `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/middleware.ts`, `middleware.ts`
- Create: `netlify.toml`

**Interfaces:**
- Produces: `criarClienteBrowser()`, `criarClienteServidor()`, `atualizarSessao(request)`

- [ ] **Step 1: Install the SDK**

```bash
npm install @supabase/supabase-js @supabase/ssr
```

- [ ] **Step 2: Write the browser client**

```typescript
// src/lib/supabase/client.ts
import { createBrowserClient } from '@supabase/ssr'

export function criarClienteBrowser() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  )
}
```

- [ ] **Step 3: Write the server client**

```typescript
// src/lib/supabase/server.ts
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function criarClienteServidor() {
  const cookieStore = await cookies()

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            )
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The middleware refreshes the session, so this is safe to ignore.
          }
        },
      },
    },
  )
}
```

- [ ] **Step 4: Write the middleware session refresher**

```typescript
// src/lib/supabase/middleware.ts
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function atualizarSessao(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  const { data } = await supabase.auth.getClaims()
  const logado = Boolean(data?.claims)

  if (!logado && !request.nextUrl.pathname.startsWith('/login')) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (logado && request.nextUrl.pathname.startsWith('/login')) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  return response
}
```

- [ ] **Step 5: Wire the middleware**

```typescript
// middleware.ts (project root)
import { type NextRequest } from 'next/server'
import { atualizarSessao } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await atualizarSessao(request)
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
```

- [ ] **Step 6: Verify the redirect works**

Run: `npm run dev`, then open `http://localhost:3000`
Expected: redirected to `/login` (which 404s for now — that is correct, the page arrives in Task 5).

- [ ] **Step 7: Write `netlify.toml`**

```toml
[build]
  command = "npm run build"
  publish = ".next"

[build.environment]
  NODE_VERSION = "20.9.0"
```

- [ ] **Step 8: Deploy**

Connect the repository in the Netlify dashboard, add the three environment variables from `.env.local` under Site settings → Environment variables, and trigger a deploy.
Expected: build succeeds and the deployed URL redirects to `/login`.

- [ ] **Step 9: Commit point** *(owner triggers)*

```bash
git add src/lib/supabase middleware.ts netlify.toml
git commit -m "feat: supabase clients, session middleware, netlify deploy"
```

---

# PHASE 1 — Access

### Task 5: Login screen

**Files:**
- Create: `src/app/login/page.tsx`, `src/actions/auth.ts`
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Consumes: `criarClienteServidor()` from Task 4
- Produces: `entrar(formData) -> {erro: string} | never`, `sair() -> never`

- [ ] **Step 1: Write the auth actions**

```typescript
// src/actions/auth.ts
'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export async function entrar(_estadoAnterior: unknown, formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  const senha = String(formData.get('senha') ?? '')

  if (!email || !senha) return { erro: 'Informe e-mail e senha.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha })

  if (error) return { erro: 'E-mail ou senha incorretos.' }

  revalidatePath('/', 'layout')
  redirect('/')
}

export async function sair() {
  const supabase = await criarClienteServidor()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}
```

The error message is deliberately identical for unknown e-mail and wrong password — telling them apart would let anyone enumerate valid accounts.

- [ ] **Step 2: Write the login page**

```tsx
// src/app/login/page.tsx
'use client'

import { useActionState } from 'react'
import { entrar } from '@/actions/auth'

export default function LoginPage() {
  const [estado, acao, pendente] = useActionState(entrar, { erro: '' })

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form action={acao} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold">Vitrine Modas</h1>

        <input
          name="email" type="email" required autoComplete="username"
          placeholder="E-mail"
          className="w-full rounded-lg border p-4 text-lg"
        />
        <input
          name="senha" type="password" required autoComplete="current-password"
          placeholder="Senha"
          className="w-full rounded-lg border p-4 text-lg"
        />

        {estado?.erro && <p className="text-red-600">{estado.erro}</p>}

        <button
          type="submit" disabled={pendente}
          className="w-full rounded-lg bg-black p-4 text-lg text-white disabled:opacity-50"
        >
          {pendente ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
```

Inputs are `p-4 text-lg` because this is used one-handed on a phone at a counter — small controls are the most common reason staff abandon a tool like this.

- [ ] **Step 3: Verify login works**

Run `npm run dev`, open `http://localhost:3000`, sign in with the test account.
Expected: redirected to `/`. Wrong password shows "E-mail ou senha incorretos." without redirecting.

- [ ] **Step 4: Verify the session survives a reload**

Reload the page.
Expected: still logged in, no redirect to `/login`.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/app/login src/actions/auth.ts
git commit -m "feat: login screen"
```

---

### Task 6: Authenticated shell

**Files:**
- Create: `src/app/(app)/layout.tsx`
- Move: `src/app/page.tsx` → `src/app/(app)/page.tsx`

**Interfaces:**
- Consumes: `sair()` from Task 5
- Produces: the authenticated shell with bottom navigation

- [ ] **Step 1: Write the shell**

```tsx
// src/app/(app)/layout.tsx
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sair } from '@/actions/auth'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between border-b p-4">
        <span className="font-semibold">Vitrine Modas</span>
        <form action={sair}>
          <button className="text-sm text-neutral-500">Sair</button>
        </form>
      </header>

      <main className="flex-1 p-4">{children}</main>

      <nav className="grid grid-cols-3 border-t text-center">
        <Link href="/" className="p-4">Vender</Link>
        <Link href="/estoque" className="p-4">Estoque</Link>
        <Link href="/historico" className="p-4">Hoje</Link>
      </nav>
    </div>
  )
}
```

`getUser()` is used here rather than `getClaims()` because this call must hit the auth server: a Server Component deciding what to render should not trust a cookie the middleware only decoded.

- [ ] **Step 2: Replace the scaffold home page**

```tsx
// src/app/(app)/page.tsx
export default function VendaPage() {
  return <p className="text-neutral-500">Tela de venda — Task 14.</p>
}
```

- [ ] **Step 3: Verify**

Run `npm run dev` and sign in.
Expected: header with the store name and a "Sair" button, bottom navigation with three items, and "Sair" returning to `/login`.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add src/app
git commit -m "feat: authenticated shell"
```

---

# PHASE 2 — Core operation

### Task 7: Text normalisation and typo suggestion

**Files:**
- Create: `src/lib/texto.ts`
- Test: `tests/unit/texto.test.ts`

**Interfaces:**
- Produces: `normalizar(txt: string): string`, `distancia(a: string, b: string): number`, `sugerirParecido<T>(entrada: string, candidatos: T[], obterNome: (c: T) => string): T | null`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/texto.test.ts
import { describe, it, expect } from 'vitest'
import { normalizar, distancia, sugerirParecido } from '@/lib/texto'

describe('normalizar', () => {
  it('remove acentos, caixa e espaços repetidos', () => {
    expect(normalizar('  Camisêta   Silk ')).toBe('CAMISETA SILK')
  })

  it('trata entrada vazia', () => {
    expect(normalizar('')).toBe('')
  })
})

describe('distancia', () => {
  it('é zero para strings iguais', () => {
    expect(distancia('GREENISH', 'GREENISH')).toBe(0)
  })

  it('conta uma letra faltando', () => {
    expect(distancia('GRENISH', 'GREENISH')).toBe(1)
  })

  it('conta troca de letras', () => {
    expect(distancia('MARESIA', 'MAREZIA')).toBe(1)
  })
})

describe('sugerirParecido', () => {
  const marcas = [{ nome: 'Greenish' }, { nome: 'Maresia' }, { nome: 'Hang Loose' }]

  it('sugere a marca certa para um erro de digitação', () => {
    expect(sugerirParecido('grenish', marcas, (m) => m.nome)?.nome).toBe('Greenish')
  })

  it('ignora acento e caixa', () => {
    expect(sugerirParecido('marézia', marcas, (m) => m.nome)?.nome).toBe('Maresia')
  })

  it('não sugere nada para uma marca genuinamente nova', () => {
    expect(sugerirParecido('Colcci', marcas, (m) => m.nome)).toBeNull()
  })

  it('não sugere para entrada exata (não há o que corrigir)', () => {
    expect(sugerirParecido('Greenish', marcas, (m) => m.nome)).toBeNull()
  })

  it('não sugere para entrada curta demais', () => {
    expect(sugerirParecido('ab', marcas, (m) => m.nome)).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- texto`
Expected: FAIL, cannot resolve `@/lib/texto`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/texto.ts

/** Uppercase, unaccented, whitespace-collapsed. Mirrors public.normalizar() in SQL. */
export function normalizar(txt: string): string {
  return txt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

/** Levenshtein distance over normalised input. */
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
 * Returns an existing candidate that the input most likely meant to be, or null.
 *
 * Deliberately conservative: an exact match returns null (nothing to correct),
 * and the tolerance grows with length — one edit for short names, two for long
 * ones. A false suggestion is annoying; a missed one only costs a duplicate the
 * merge action can still fix.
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
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- texto`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/lib/texto.ts tests/unit/texto.test.ts
git commit -m "feat: text normalisation and typo suggestion"
```

---

### Task 8: Price computation

**Files:**
- Create: `src/lib/preco.ts`
- Test: `tests/unit/preco.test.ts`

**Interfaces:**
- Produces: `type Arredondamento = 'nenhum' | 'centavo_90' | 'inteiro'`, `calcularPrecoVenda(custo: number, margemPercentual: number, arredondamento: Arredondamento): number`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/preco.test.ts
import { describe, it, expect } from 'vitest'
import { calcularPrecoVenda } from '@/lib/preco'

describe('calcularPrecoVenda', () => {
  it('aplica a margem sem arredondar', () => {
    expect(calcularPrecoVenda(39.81, 120, 'nenhum')).toBe(87.58)
  })

  it('arredonda para cima terminando em ,90', () => {
    expect(calcularPrecoVenda(39.81, 120, 'centavo_90')).toBe(87.9)
  })

  it('mantém o valor quando já termina em ,90', () => {
    expect(calcularPrecoVenda(40.86, 120, 'centavo_90')).toBe(89.9)
  })

  it('arredonda para o inteiro acima', () => {
    expect(calcularPrecoVenda(39.81, 120, 'inteiro')).toBe(88)
  })

  it('usa o custo com três casas da nota fiscal', () => {
    expect(calcularPrecoVenda(42.655, 120, 'centavo_90')).toBe(93.9)
  })

  it('margem zero devolve o próprio custo', () => {
    expect(calcularPrecoVenda(50, 0, 'nenhum')).toBe(50)
  })

  it('rejeita custo negativo', () => {
    expect(() => calcularPrecoVenda(-1, 120, 'nenhum')).toThrow()
  })
})
```

`calcularPrecoVenda(40.86, 120, 'centavo_90')` is the interesting case: `40.86 × 2.2 = 89.892`, which must land on `89.90` and not jump to `90.90`.

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- preco`
Expected: FAIL, cannot resolve `@/lib/preco`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/preco.ts

export type Arredondamento = 'nenhum' | 'centavo_90' | 'inteiro'

/**
 * Selling price from invoice cost plus margin.
 *
 * Money is computed in cents (integers) to keep binary floating point out of
 * the result: 39.81 * 2.2 is 87.58200000000001 in IEEE-754, and a price the
 * customer sees must not depend on that.
 */
export function calcularPrecoVenda(
  custo: number,
  margemPercentual: number,
  arredondamento: Arredondamento,
): number {
  if (custo < 0) throw new Error('Custo não pode ser negativo.')
  if (margemPercentual < 0) throw new Error('Margem não pode ser negativa.')

  const centavos = Math.round(custo * 100 * (1 + margemPercentual / 100))

  switch (arredondamento) {
    case 'nenhum':
      return centavos / 100

    case 'inteiro':
      return Math.ceil(centavos / 100)

    case 'centavo_90': {
      const reais = Math.floor(centavos / 100)
      const resto = centavos % 100
      // Already at or below ,90 in the same real → stay in it; otherwise climb.
      return resto <= 90 ? reais + 0.9 : reais + 1 + 0.9
    }
  }
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- preco`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/lib/preco.ts tests/unit/preco.test.ts
git commit -m "feat: selling price computation"
```

---

### Task 9: Size vocabulary

**Files:**
- Create: `src/lib/tamanhos.ts`
- Test: `tests/unit/tamanhos.test.ts`

**Interfaces:**
- Produces: `TAMANHOS_LETRA: string[]`, `ehTamanho(txt: string): boolean`, `ordenarTamanhos(tamanhos: (string | null)[]): (string | null)[]`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/tamanhos.test.ts
import { describe, it, expect } from 'vitest'
import { ehTamanho, ordenarTamanhos } from '@/lib/tamanhos'

describe('ehTamanho', () => {
  it('aceita tamanhos em letra', () => {
    expect(ehTamanho('P')).toBe(true)
    expect(ehTamanho('gg')).toBe(true)
    expect(ehTamanho('Único')).toBe(true)
  })

  it('aceita tamanhos numéricos de vestuário', () => {
    expect(ehTamanho('38')).toBe(true)
    expect(ehTamanho('42')).toBe(true)
  })

  it('recusa números fora da faixa de vestuário', () => {
    expect(ehTamanho('4078')).toBe(false)
    expect(ehTamanho('0')).toBe(false)
  })

  it('recusa palavras comuns', () => {
    expect(ehTamanho('PRETO')).toBe(false)
  })
})

describe('ordenarTamanhos', () => {
  it('ordena letras pela grade, não pelo alfabeto', () => {
    expect(ordenarTamanhos(['G', 'PP', 'M', 'GG', 'P'])).toEqual(['PP', 'P', 'M', 'G', 'GG'])
  })

  it('coloca números em ordem numérica depois das letras', () => {
    expect(ordenarTamanhos(['40', 'M', '38'])).toEqual(['M', '38', '40'])
  })

  it('joga tamanho pendente (null) para o fim', () => {
    expect(ordenarTamanhos(['M', null, 'P'])).toEqual(['P', 'M', null])
  })
})
```

`4078` must be rejected: it is the `GEOFV-4078` reference printed on every line of the sample invoice, and treating it as a size would corrupt every import in Phase 3.

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- tamanhos`
Expected: FAIL, cannot resolve `@/lib/tamanhos`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/tamanhos.ts
import { normalizar } from './texto'

export const TAMANHOS_LETRA = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG', 'UNICO'] as const

const NUMERICO_MIN = 12   // children's sizes start here
const NUMERICO_MAX = 60   // nothing in clothing goes beyond this

export function ehTamanho(txt: string): boolean {
  const t = normalizar(txt)
  if ((TAMANHOS_LETRA as readonly string[]).includes(t)) return true

  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t)
    return n >= NUMERICO_MIN && n <= NUMERICO_MAX
  }

  return false
}

export function ordenarTamanhos(tamanhos: (string | null)[]): (string | null)[] {
  return [...tamanhos].sort((a, b) => peso(a) - peso(b))
}

function peso(tamanho: string | null): number {
  if (tamanho === null) return 10_000            // pending sizes last
  const t = normalizar(tamanho)

  const indice = (TAMANHOS_LETRA as readonly string[]).indexOf(t)
  if (indice >= 0) return indice                  // letters first, in grade order

  if (/^\d{1,2}$/.test(t)) return 100 + Number(t) // then numbers, ascending

  return 9_000                                    // anything unrecognised, before null
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- tamanhos`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/lib/tamanhos.ts tests/unit/tamanhos.test.ts
git commit -m "feat: size vocabulary and ordering"
```

---

### Task 10: Transactional RPCs and their integration tests

**Files:**
- Create: `supabase/migrations/<timestamp>_rpc.sql`
- Create: `tests/integracao/setup.ts`, `tests/integracao/estoque.test.ts`
- Create: `vitest.integracao.config.ts`
- Modify: `package.json` (add `test:db` script)

**Interfaces:**
- Produces SQL functions:
  - `public.dar_entrada(p_item_id uuid, p_quantidade int, p_tipo text, p_custo_unitario numeric default null, p_descricao_origem text default null, p_nf_chave text default null) returns integer`
  - `public.ajustar_saldo(p_item_id uuid, p_novo_saldo int, p_motivo text) returns integer`
  - `public.registrar_venda(p_itens jsonb, p_forma_pagamento text) returns uuid`
  - `public.estornar_venda(p_venda_id uuid) returns void`

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new rpc
```

- [ ] **Step 2: Write the functions**

```sql
-- Every balance change lives in one of these functions. They are the only
-- writers of movimentos_estoque, which is what keeps the ledger and the
-- balance impossible to disagree: both happen in one statement or neither does.

create or replace function public.dar_entrada(
  p_item_id           uuid,
  p_quantidade        integer,
  p_tipo              text,
  p_custo_unitario    numeric default null,
  p_descricao_origem  text default null,
  p_nf_chave          text default null
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_saldo   integer;
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'sem usuario autenticado';
  end if;

  if p_quantidade <= 0 then
    raise exception 'quantidade deve ser positiva, recebido %', p_quantidade;
  end if;

  if p_tipo not in ('inventario_inicial', 'entrada_nf', 'entrada_manual') then
    raise exception 'tipo de entrada invalido: %', p_tipo;
  end if;

  -- Weighted-average cost. In an UPDATE's SET list, column references are the
  -- pre-update values, so `saldo` here is the balance before this entry.
  update itens_estoque
     set saldo = saldo + p_quantidade,
         custo_medio = case
           when p_custo_unitario is null then custo_medio
           when custo_medio is null or saldo = 0 then p_custo_unitario
           else round(((custo_medio * saldo) + (p_custo_unitario * p_quantidade))
                      / (saldo + p_quantidade), 3)
         end,
         atualizado_em = now()
   where id = p_item_id
   returning saldo into v_saldo;

  if v_saldo is null then
    raise exception 'item de estoque nao encontrado: %', p_item_id;
  end if;

  insert into movimentos_estoque
    (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave)
  values
    (p_item_id, p_tipo, p_quantidade, v_saldo, v_usuario, p_descricao_origem, p_nf_chave);

  return v_saldo;
end $$;


create or replace function public.ajustar_saldo(
  p_item_id     uuid,
  p_novo_saldo  integer,
  p_motivo      text
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_saldo_atual integer;
  v_delta       integer;
  v_usuario     uuid := auth.uid();
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_novo_saldo < 0 then raise exception 'saldo nao pode ser negativo'; end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'motivo do ajuste e obrigatorio';
  end if;

  select saldo into v_saldo_atual from itens_estoque where id = p_item_id for update;
  if v_saldo_atual is null then
    raise exception 'item de estoque nao encontrado: %', p_item_id;
  end if;

  v_delta := p_novo_saldo - v_saldo_atual;
  if v_delta = 0 then return v_saldo_atual; end if;

  update itens_estoque set saldo = p_novo_saldo, atualizado_em = now() where id = p_item_id;

  insert into movimentos_estoque
    (item_id, tipo, quantidade, saldo_apos, usuario_id, motivo)
  values
    (p_item_id, 'ajuste', v_delta, p_novo_saldo, v_usuario, p_motivo);

  return p_novo_saldo;
end $$;


-- p_itens: [{"item_id": uuid, "quantidade": int, "preco_unitario": num, "desconto_unitario": num}]
create or replace function public.registrar_venda(
  p_itens            jsonb,
  p_forma_pagamento  text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_venda_id  uuid;
  v_usuario   uuid := auth.uid();
  v_item      jsonb;
  v_item_id   uuid;
  v_qtd       integer;
  v_preco     numeric(10,2);
  v_desconto  numeric(10,2);
  v_saldo     integer;
  v_custo     numeric(10,3);
  v_bruto     numeric(10,2) := 0;
  v_desc_tot  numeric(10,2) := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;

  insert into vendas (usuario_id, forma_pagamento)
  values (v_usuario, p_forma_pagamento)
  returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    -- The saldo >= 0 CHECK aborts the whole transaction when stock is short.
    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then
      raise exception 'item de estoque nao encontrado: %', v_item_id;
    end if;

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

  update vendas
     set total_bruto = v_bruto,
         desconto_total = v_desc_tot,
         total_liquido = v_bruto - v_desc_tot
   where id = v_venda_id;

  return v_venda_id;
end $$;


create or replace function public.estornar_venda(p_venda_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_status  text;
  v_linha   record;
  v_saldo   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;

  select status into v_status from vendas where id = p_venda_id for update;
  if v_status is null then raise exception 'venda nao encontrada: %', p_venda_id; end if;
  if v_status = 'estornada' then raise exception 'venda ja estornada'; end if;

  for v_linha in select item_id, quantidade from venda_itens where venda_id = p_venda_id loop
    update itens_estoque
       set saldo = saldo + v_linha.quantidade, atualizado_em = now()
     where id = v_linha.item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id)
    values
      (v_linha.item_id, 'estorno', v_linha.quantidade, v_saldo, v_usuario, p_venda_id);
  end loop;

  update vendas
     set status = 'estornada', estornada_em = now(), estornada_por = v_usuario
   where id = p_venda_id;
end $$;
```

`security invoker` is deliberate: these functions must run as the signed-in employee so `auth.uid()` is real and RLS still applies. `security definer` would let an unauthenticated caller move stock.

- [ ] **Step 3: Push the migration**

```bash
npx supabase db push --linked
```

- [ ] **Step 4: Write the integration test setup**

```typescript
// tests/integracao/setup.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

/** Signs in as the test employee so auth.uid() is populated inside the RPCs. */
export async function clienteAutenticado(): Promise<SupabaseClient> {
  const supabase = createClient(url, anon)
  const { error } = await supabase.auth.signInWithPassword({
    email: process.env.TESTE_EMAIL!,
    password: process.env.TESTE_SENHA!,
  })
  if (error) throw new Error(`Login de teste falhou: ${error.message}`)
  return supabase
}

/** Creates an isolated brand/type/stock line and returns their ids. */
export async function criarItemDeTeste(
  supabase: SupabaseClient,
  preco = 89.9,
  sufixo = String(Date.now()),
) {
  const { data: marca } = await supabase
    .from('marcas').insert({ nome: `MarcaTeste${sufixo}` }).select('id').single()
  const { data: tipo } = await supabase
    .from('tipos_peca').insert({ nome: `TipoTeste${sufixo}` }).select('id').single()
  const { data: item } = await supabase
    .from('itens_estoque')
    .insert({ marca_id: marca!.id, tipo_id: tipo!.id, tamanho: 'M', preco_venda: preco })
    .select('id').single()

  return { marcaId: marca!.id, tipoId: tipo!.id, itemId: item!.id }
}
```

- [ ] **Step 5: Write the integration config and script**

```typescript
// vitest.integracao.config.ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integracao/**/*.test.ts'],
    setupFiles: [],
    env: { ...process.env },
    testTimeout: 20_000,
  },
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
})
```

Add to `package.json`:
```json
"test:db": "dotenv -e .env.local -- vitest run --config vitest.integracao.config.ts"
```
and install the loader:
```bash
npm install -D dotenv-cli
```
Add `TESTE_EMAIL=teste@vitrine.local` and `TESTE_SENHA=<the password from Task 3>` to `.env.local` and to `.env.example` (without the value).

- [ ] **Step 6: Write the failing integration tests**

```typescript
// tests/integracao/estoque.test.ts
import { describe, it, expect, beforeAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado, criarItemDeTeste } from './setup'

describe('dar_entrada', () => {
  let supabase: SupabaseClient

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  it('soma ao saldo e grava o movimento', async () => {
    const { itemId } = await criarItemDeTeste(supabase)

    const { data: saldo, error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId,
      p_quantidade: 3,
      p_tipo: 'inventario_inicial',
    })

    expect(error).toBeNull()
    expect(saldo).toBe(3)

    const { data: movimentos } = await supabase
      .from('movimentos_estoque').select('*').eq('item_id', itemId)

    expect(movimentos).toHaveLength(1)
    expect(movimentos![0].tipo).toBe('inventario_inicial')
    expect(movimentos![0].quantidade).toBe(3)
    expect(movimentos![0].saldo_apos).toBe(3)
  })

  it('calcula custo médio ponderado entre duas entradas', async () => {
    const { itemId } = await criarItemDeTeste(supabase)

    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 10,
    })
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual', p_custo_unitario: 20,
    })

    const { data: item } = await supabase
      .from('itens_estoque').select('custo_medio, saldo').eq('id', itemId).single()

    expect(item!.saldo).toBe(4)
    expect(Number(item!.custo_medio)).toBe(15)
  })

  it('recusa quantidade zero ou negativa', async () => {
    const { itemId } = await criarItemDeTeste(supabase)

    const { error } = await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 0, p_tipo: 'entrada_manual',
    })

    expect(error).not.toBeNull()
  })
})

describe('ajustar_saldo', () => {
  let supabase: SupabaseClient

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  it('corrige o saldo e registra o motivo', async () => {
    const { itemId } = await criarItemDeTeste(supabase)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 5, p_tipo: 'inventario_inicial',
    })

    const { data: novoSaldo, error } = await supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 3, p_motivo: 'contagem física',
    })

    expect(error).toBeNull()
    expect(novoSaldo).toBe(3)

    const { data: ajuste } = await supabase
      .from('movimentos_estoque').select('*').eq('item_id', itemId).eq('tipo', 'ajuste').single()

    expect(ajuste!.quantidade).toBe(-2)
    expect(ajuste!.motivo).toBe('contagem física')
  })

  it('exige motivo', async () => {
    const { itemId } = await criarItemDeTeste(supabase)

    const { error } = await supabase.rpc('ajustar_saldo', {
      p_item_id: itemId, p_novo_saldo: 1, p_motivo: '   ',
    })

    expect(error).not.toBeNull()
  })
})
```

- [ ] **Step 7: Run the integration tests**

Run: `npm run test:db`
Expected: PASS, 5 tests. A failure on login means the test user from Task 3 was not created or `.env.local` is missing `TESTE_EMAIL`/`TESTE_SENHA`.

- [ ] **Step 8: Write the sale tests**

```typescript
// tests/integracao/vendas.test.ts
import { describe, it, expect, beforeAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado, criarItemDeTeste } from './setup'

describe('registrar_venda', () => {
  let supabase: SupabaseClient

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  it('baixa o estoque e totaliza a venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase, 89.9)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 3, p_tipo: 'entrada_manual', p_custo_unitario: 40,
    })

    const { data: vendaId, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_forma_pagamento: 'pix',
    })

    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(1)

    const { data: venda } = await supabase
      .from('vendas').select('*').eq('id', vendaId).single()
    expect(Number(venda!.total_bruto)).toBe(179.8)
    expect(Number(venda!.total_liquido)).toBe(179.8)
    expect(venda!.forma_pagamento).toBe('pix')
  })

  it('registra o desconto separadamente do preço', async () => {
    const { itemId } = await criarItemDeTeste(supabase, 89.9)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    })

    const { data: vendaId } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 9.9 }],
      p_forma_pagamento: 'dinheiro',
    })

    const { data: venda } = await supabase
      .from('vendas').select('*').eq('id', vendaId).single()

    expect(Number(venda!.total_bruto)).toBe(89.9)
    expect(Number(venda!.desconto_total)).toBe(9.9)
    expect(Number(venda!.total_liquido)).toBe(80)
  })

  it('congela o custo no item da venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual', p_custo_unitario: 40,
    })

    const { data: vendaId } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_forma_pagamento: 'cartao',
    })

    const { data: linha } = await supabase
      .from('venda_itens').select('custo_unitario').eq('venda_id', vendaId).single()

    expect(Number(linha!.custo_unitario)).toBe(40)
  })

  it('recusa venda acima do saldo e não deixa rastro', async () => {
    const { itemId } = await criarItemDeTeste(supabase)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    })

    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 5, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_forma_pagamento: 'pix',
    })

    expect(error).not.toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(1)

    const { count } = await supabase
      .from('movimentos_estoque')
      .select('*', { count: 'exact', head: true })
      .eq('item_id', itemId).eq('tipo', 'venda')
    expect(count).toBe(0)
  })
})

describe('estornar_venda', () => {
  let supabase: SupabaseClient

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  it('devolve o estoque e marca a venda', async () => {
    const { itemId } = await criarItemDeTeste(supabase)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 2, p_tipo: 'entrada_manual',
    })
    const { data: vendaId } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 2, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_forma_pagamento: 'pix',
    })

    const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })
    expect(error).toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(2)

    const { data: venda } = await supabase
      .from('vendas').select('status').eq('id', vendaId).single()
    expect(venda!.status).toBe('estornada')
  })

  it('recusa estornar duas vezes', async () => {
    const { itemId } = await criarItemDeTeste(supabase)
    await supabase.rpc('dar_entrada', {
      p_item_id: itemId, p_quantidade: 1, p_tipo: 'entrada_manual',
    })
    const { data: vendaId } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 89.9, desconto_unitario: 0 }],
      p_forma_pagamento: 'pix',
    })

    await supabase.rpc('estornar_venda', { p_venda_id: vendaId })
    const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })

    expect(error).not.toBeNull()
  })
})
```

The "recusa venda acima do saldo" test is the most important in the plan: it proves the whole transaction rolls back, leaving neither a partial sale nor a phantom ledger row.

- [ ] **Step 9: Run**

Run: `npm run test:db`
Expected: PASS, 11 tests.

- [ ] **Step 10: Commit point** *(owner triggers)*

```bash
git add supabase tests/integracao vitest.integracao.config.ts package.json
git commit -m "feat: transactional stock and sale functions"
```

---

### Task 11: Garment type dictionary seed

**Files:**
- Create: `supabase/migrations/<timestamp>_seed_tipos.sql`

**Interfaces:**
- Produces: `tipos_peca` populated with canonical names and aliases

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new seed_tipos
```

- [ ] **Step 2: Write the seed**

```sql
-- Aliases are stored normalised (uppercase, unaccented) so lookup is a plain
-- array containment check against public.normalizar(<invoice term>).
insert into public.tipos_peca (nome, aliases) values
  ('Camiseta',   array['CAMISETA', 'CAMISA', 'CAM', 'T-SHIRT', 'TSHIRT', 'BABY LOOK']),
  ('Polo',       array['POLO', 'CAMISA POLO', 'CAMISETA POLO']),
  ('Regata',     array['REGATA', 'MACHAO']),
  ('Bermuda',    array['BERMUDA', 'BERMUDAS']),
  ('Boardshort', array['BOARDSHORT', 'BOARD SHORT', 'BOARD', 'BOARD OCEAN', 'SHORT PRAIA']),
  ('Calça',      array['CALCA', 'CALCAS', 'JEANS']),
  ('Short',      array['SHORT', 'SHORTS', 'SHORTINHO']),
  ('Blusa',      array['BLUSA', 'BLUSINHA']),
  ('Vestido',    array['VESTIDO']),
  ('Saia',       array['SAIA']),
  ('Moletom',    array['MOLETOM', 'BLUSA DE FRIO', 'CASACO']),
  ('Jaqueta',    array['JAQUETA']),
  ('Boné',       array['BONE', 'BONES', 'CAP']),
  ('Sunga',      array['SUNGA']),
  ('Biquíni',    array['BIQUINI']),
  ('Chinelo',    array['CHINELO', 'SANDALIA'])
on conflict do nothing;
```

`CAMISA` maps to `Camiseta` because the owner confirmed they are the same thing in this store — this is a business decision encoded in data, editable later without touching code.

- [ ] **Step 3: Push and verify**

```bash
npx supabase db push --linked
```
Then in the SQL editor:
```sql
select nome from public.tipos_peca where 'BOARD OCEAN' = any(aliases);
```
Expected: one row, `Boardshort`.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add supabase
git commit -m "feat: seed garment type dictionary"
```

---

### Task 12: Catalogue actions — brands and types

**Files:**
- Create: `src/actions/catalogo.ts`
- Create: `src/components/MarcaInput.tsx`

**Interfaces:**
- Consumes: `sugerirParecido` (Task 7), `criarClienteServidor` (Task 4)
- Produces:
  - `listarMarcas(): Promise<Marca[]>` where `Marca = {id: string, nome: string}`
  - `criarMarca(nome: string): Promise<{marca?: Marca, sugestao?: Marca, erro?: string}>`
  - `listarTipos(): Promise<TipoPeca[]>` where `TipoPeca = {id: string, nome: string}`

- [ ] **Step 1: Write the actions**

```typescript
// src/actions/catalogo.ts
'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sugerirParecido, normalizar } from '@/lib/texto'

export type Marca = { id: string; nome: string }
export type TipoPeca = { id: string; nome: string }

export async function listarMarcas(): Promise<Marca[]> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase.from('marcas').select('id, nome').order('nome')
  return data ?? []
}

export async function listarTipos(): Promise<TipoPeca[]> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase.from('tipos_peca').select('id, nome').order('nome')
  return data ?? []
}

/**
 * Creates a brand, but first checks for a near-identical existing one.
 *
 * When `confirmado` is false and a close match exists, nothing is written and
 * the suggestion comes back for the UI to ask about. The caller re-invokes with
 * `confirmado: true` to force creation.
 */
export async function criarMarca(
  nome: string,
  confirmado = false,
): Promise<{ marca?: Marca; sugestao?: Marca; erro?: string }> {
  const limpo = nome.trim()
  if (limpo.length < 2) return { erro: 'Informe o nome da marca.' }

  const existentes = await listarMarcas()

  if (!confirmado) {
    const parecida = sugerirParecido(limpo, existentes, (m) => m.nome)
    if (parecida) return { sugestao: parecida }
  }

  const supabase = await criarClienteServidor()
  const { data, error } = await supabase
    .from('marcas').insert({ nome: limpo }).select('id, nome').single()

  // 23505 = unique_violation on nome_normalizado: the brand already exists
  // under a different spelling of case/accents. Return it instead of failing.
  if (error?.code === '23505') {
    const { data: existente } = await supabase
      .from('marcas').select('id, nome')
      .eq('nome_normalizado', normalizar(limpo))
      .single()
    return existente ? { marca: existente } : { erro: 'Marca já cadastrada.' }
  }

  if (error) return { erro: 'Não foi possível cadastrar a marca.' }

  revalidatePath('/estoque')
  return { marca: data }
}
```

- [ ] **Step 2: Write the typo-guarded input**

```tsx
// src/components/MarcaInput.tsx
'use client'

import { useState } from 'react'
import { criarMarca, type Marca } from '@/actions/catalogo'

export function MarcaInput({
  marcas, onSelecionar,
}: {
  marcas: Marca[]
  onSelecionar: (marca: Marca) => void
}) {
  const [texto, setTexto] = useState('')
  const [sugestao, setSugestao] = useState<Marca | null>(null)
  const [erro, setErro] = useState('')

  async function tentarCriar(confirmado: boolean) {
    setErro('')
    const r = await criarMarca(texto, confirmado)

    if (r.sugestao) return setSugestao(r.sugestao)
    if (r.erro) return setErro(r.erro)
    if (r.marca) {
      setSugestao(null)
      setTexto('')
      onSelecionar(r.marca)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {marcas.map((m) => (
          <button key={m.id} type="button" onClick={() => onSelecionar(m)}
            className="rounded-full border px-4 py-2">
            {m.nome}
          </button>
        ))}
      </div>

      <input
        value={texto} onChange={(e) => setTexto(e.target.value)}
        placeholder="Nova marca"
        className="w-full rounded-lg border p-4 text-lg"
      />

      {sugestao && (
        <div className="rounded-lg border border-amber-400 bg-amber-50 p-3">
          <p>Você quis dizer <strong>{sugestao.nome}</strong>?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="rounded border px-3 py-2"
              onClick={() => { onSelecionar(sugestao); setSugestao(null); setTexto('') }}>
              Sim, é essa
            </button>
            <button type="button" className="rounded border px-3 py-2"
              onClick={() => tentarCriar(true)}>
              Não, criar &quot;{texto}&quot;
            </button>
          </div>
        </div>
      )}

      {erro && <p className="text-red-600">{erro}</p>}

      {!sugestao && texto.length >= 2 && (
        <button type="button" onClick={() => tentarCriar(false)}
          className="w-full rounded-lg border p-3">
          Cadastrar &quot;{texto}&quot;
        </button>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Verify manually**

Add a temporary page or use the stock screen from Task 13. Type `Greenish`, create it; then type `grenish` and press Cadastrar.
Expected: the amber suggestion box offers "Greenish", and choosing "Não, criar" creates the second brand only on explicit confirmation.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add src/actions/catalogo.ts src/components/MarcaInput.tsx
git commit -m "feat: brand and type catalogue with typo guard"
```

---

### Task 13: Manual stock entry with bulk mode

**Files:**
- Create: `src/actions/estoque.ts`
- Create: `src/app/(app)/estoque/novo/page.tsx`
- Create: `src/app/(app)/estoque/page.tsx`

**Interfaces:**
- Consumes: `dar_entrada` RPC (Task 10), `listarMarcas`/`listarTipos` (Task 12), `TAMANHOS_LETRA` (Task 9), `calcularPrecoVenda` (Task 8)
- Produces:
  - `type LinhaEstoque = {id, marca, tipo, tamanho: string|null, preco: number, saldo: number, pendenteTamanho: boolean}`
  - `listarEstoque(filtro?: {marcaId?: string, tamanho?: string, incluirZerados?: boolean}): Promise<LinhaEstoque[]>`
  - `entradaManual(input: {marcaId, tipoId, tamanho: string|null, preco: number, quantidade: number, custo?: number, tipoMovimento: 'entrada_manual'|'inventario_inicial'}): Promise<{erro?: string, itemId?: string}>`
  - `lerConfiguracoes(): Promise<{margemPadrao: number, arredondamento: Arredondamento}>`

- [ ] **Step 1: Write the stock actions**

```typescript
// src/actions/estoque.ts
'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type LinhaEstoque = {
  id: string
  marca: string
  marcaId: string
  tipo: string
  tamanho: string | null
  preco: number
  saldo: number
  pendenteTamanho: boolean
}

export async function listarEstoque(
  filtro: { marcaId?: string; tamanho?: string; incluirZerados?: boolean } = {},
): Promise<LinhaEstoque[]> {
  const supabase = await criarClienteServidor()

  let query = supabase
    .from('itens_estoque')
    .select('id, tamanho, preco_venda, saldo, pendente_tamanho, marcas(id, nome), tipos_peca(nome)')
    .eq('ativo', true)

  // The sale screen must never offer what is not there; the stock screen must
  // still show a zeroed line, otherwise a wrong balance becomes unreachable —
  // the item disappears exactly when someone needs to correct it.
  if (!filtro.incluirZerados) query = query.gt('saldo', 0)

  if (filtro.marcaId) query = query.eq('marca_id', filtro.marcaId)
  if (filtro.tamanho) query = query.eq('tamanho', filtro.tamanho)

  const { data } = await query
  type Bruto = {
    id: string; tamanho: string | null; preco_venda: number; saldo: number
    pendente_tamanho: boolean
    marcas: { id: string; nome: string }; tipos_peca: { nome: string }
  }

  return ((data ?? []) as unknown as Bruto[]).map((r) => ({
    id: r.id,
    marca: r.marcas.nome,
    marcaId: r.marcas.id,
    tipo: r.tipos_peca.nome,
    tamanho: r.tamanho,
    preco: Number(r.preco_venda),
    saldo: r.saldo,
    pendenteTamanho: r.pendente_tamanho,
  }))
}

export async function entradaManual(input: {
  marcaId: string
  tipoId: string
  tamanho: string | null
  preco: number
  quantidade: number
  custo?: number
  tipoMovimento: 'entrada_manual' | 'inventario_inicial'
}): Promise<{ erro?: string; itemId?: string }> {
  if (input.quantidade <= 0) return { erro: 'Quantidade deve ser maior que zero.' }
  if (input.preco <= 0) return { erro: 'Informe o preço de venda.' }

  const supabase = await criarClienteServidor()

  // Find-or-create the stock line. A null size needs `.is()`, not `.eq()` —
  // in SQL `tamanho = NULL` is never true, so using eq here would miss every
  // pending-size line and create a duplicate on each entry.
  let busca = supabase
    .from('itens_estoque')
    .select('id')
    .eq('marca_id', input.marcaId)
    .eq('tipo_id', input.tipoId)
    .eq('preco_venda', input.preco)

  busca = input.tamanho === null
    ? busca.is('tamanho', null)
    : busca.eq('tamanho', input.tamanho)

  const { data: existente } = await busca.maybeSingle()

  let itemId = existente?.id

  if (!itemId) {
    const { data: criado, error } = await supabase
      .from('itens_estoque')
      .insert({
        marca_id: input.marcaId,
        tipo_id: input.tipoId,
        tamanho: input.tamanho,
        pendente_tamanho: input.tamanho === null,
        preco_venda: input.preco,
      })
      .select('id')
      .single()

    if (error) return { erro: 'Não foi possível criar o item de estoque.' }
    itemId = criado.id
  }

  const { error: erroRpc } = await supabase.rpc('dar_entrada', {
    p_item_id: itemId,
    p_quantidade: input.quantidade,
    p_tipo: input.tipoMovimento,
    p_custo_unitario: input.custo ?? null,
  })

  if (erroRpc) return { erro: 'Não foi possível registrar a entrada.' }

  revalidatePath('/estoque')
  revalidatePath('/')
  return { itemId }
}

export async function lerConfiguracoes(): Promise<{
  margemPadrao: number
  arredondamento: Arredondamento
}> {
  const supabase = await criarClienteServidor()
  const { data } = await supabase
    .from('configuracoes').select('margem_padrao, arredondamento').single()

  return {
    margemPadrao: Number(data?.margem_padrao ?? 120),
    arredondamento: (data?.arredondamento ?? 'centavo_90') as Arredondamento,
  }
}
```

Add the import at the top of the file:
```typescript
import type { Arredondamento } from '@/lib/preco'
```

- [ ] **Step 2: Write the bulk entry screen**

```tsx
// src/app/(app)/estoque/novo/page.tsx
import { listarMarcas, listarTipos } from '@/actions/catalogo'
import { lerConfiguracoes } from '@/actions/estoque'
import { FormularioEntrada } from './FormularioEntrada'

export default async function NovoItemPage() {
  const [marcas, tipos, config] = await Promise.all([
    listarMarcas(), listarTipos(), lerConfiguracoes(),
  ])
  return <FormularioEntrada marcas={marcas} tipos={tipos} config={config} />
}
```

```tsx
// src/app/(app)/estoque/novo/FormularioEntrada.tsx
'use client'

import { useState } from 'react'
import { entradaManual } from '@/actions/estoque'
import { MarcaInput } from '@/components/MarcaInput'
import { TAMANHOS_LETRA } from '@/lib/tamanhos'
import { calcularPrecoVenda, type Arredondamento } from '@/lib/preco'
import type { Marca, TipoPeca } from '@/actions/catalogo'

export function FormularioEntrada({
  marcas, tipos, config,
}: {
  marcas: Marca[]
  tipos: TipoPeca[]
  config: { margemPadrao: number; arredondamento: Arredondamento }
}) {
  // Brand and type are pinned: in bulk mode they stay put while row after row
  // is entered. Re-selecting them per piece is what makes manual loading of a
  // whole rack unbearable.
  const [marca, setMarca] = useState<Marca | null>(null)
  const [tipo, setTipo] = useState<TipoPeca | null>(null)
  const [inventario, setInventario] = useState(true)

  const [tamanho, setTamanho] = useState<string>('M')
  const [preco, setPreco] = useState('')
  const [quantidade, setQuantidade] = useState('1')
  const [custo, setCusto] = useState('')

  const [lancadas, setLancadas] = useState<string[]>([])
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function lancar() {
    if (!marca || !tipo) return setErro('Escolha a marca e o tipo de peça.')
    setSalvando(true)
    setErro('')

    const r = await entradaManual({
      marcaId: marca.id,
      tipoId: tipo.id,
      tamanho,
      preco: Number(preco.replace(',', '.')),
      quantidade: Number(quantidade),
      custo: custo ? Number(custo.replace(',', '.')) : undefined,
      tipoMovimento: inventario ? 'inventario_inicial' : 'entrada_manual',
    })

    setSalvando(false)
    if (r.erro) return setErro(r.erro)

    setLancadas((l) => [`${quantidade}× ${tipo.nome} ${tamanho} R$ ${preco}`, ...l])
    setPreco('')
    setQuantidade('1')
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-semibold">Marca</h2>
        {marca
          ? <button onClick={() => setMarca(null)} className="rounded-full bg-black px-4 py-2 text-white">
              {marca.nome} ✕
            </button>
          : <MarcaInput marcas={marcas} onSelecionar={setMarca} />}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Tipo</h2>
        <div className="flex flex-wrap gap-2">
          {tipos.map((t) => (
            <button key={t.id} onClick={() => setTipo(t)}
              className={`rounded-full border px-4 py-2 ${tipo?.id === t.id ? 'bg-black text-white' : ''}`}>
              {t.nome}
            </button>
          ))}
        </div>
      </section>

      <label className="flex items-center gap-2">
        <input type="checkbox" checked={inventario} onChange={(e) => setInventario(e.target.checked)} />
        Carga inicial (contagem da loja)
      </label>

      <section className="space-y-3 rounded-lg border p-4">
        <div className="flex flex-wrap gap-2">
          {TAMANHOS_LETRA.map((t) => (
            <button key={t} onClick={() => setTamanho(t)}
              className={`rounded-full border px-4 py-2 ${tamanho === t ? 'bg-black text-white' : ''}`}>
              {t}
            </button>
          ))}
          <input value={tamanho} onChange={(e) => setTamanho(e.target.value.toUpperCase())}
            className="w-20 rounded-lg border p-2 text-center" placeholder="38" />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <input value={preco} onChange={(e) => setPreco(e.target.value)} inputMode="decimal"
            placeholder="Preço" className="rounded-lg border p-4 text-lg" />
          <input value={quantidade} onChange={(e) => setQuantidade(e.target.value)} inputMode="numeric"
            placeholder="Qtd" className="rounded-lg border p-4 text-lg" />
          <input value={custo} onChange={(e) => setCusto(e.target.value)} inputMode="decimal"
            placeholder="Custo (opc.)" className="rounded-lg border p-4 text-lg" />
        </div>

        {/* When the cost is known, the margin does the pricing arithmetic —
            the operator still overrides freely by typing in the price field. */}
        {custo && !preco && (
          <button
            type="button"
            onClick={() => setPreco(
              calcularPrecoVenda(
                Number(custo.replace(',', '.')),
                config.margemPadrao,
                config.arredondamento,
              ).toFixed(2).replace('.', ','),
            )}
            className="w-full rounded-lg border p-3">
            Sugerir preço (margem {config.margemPadrao}%)
          </button>
        )}

        <button onClick={lancar} disabled={salvando}
          className="w-full rounded-lg bg-black p-4 text-lg text-white disabled:opacity-50">
          {salvando ? 'Lançando…' : 'Lançar e continuar'}
        </button>

        {erro && <p className="text-red-600">{erro}</p>}
      </section>

      {lancadas.length > 0 && (
        <section>
          <h2 className="font-semibold">Lançadas agora ({lancadas.length})</h2>
          <ul className="mt-2 space-y-1 text-sm text-neutral-600">
            {lancadas.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Write the stock list**

```tsx
// src/app/(app)/estoque/page.tsx
import Link from 'next/link'
import { listarEstoque } from '@/actions/estoque'

export default async function EstoquePage() {
  const linhas = await listarEstoque({ incluirZerados: true })
  const pendentes = linhas.filter((l) => l.pendenteTamanho)

  return (
    <div className="space-y-4">
      <Link href="/estoque/novo" className="block rounded-lg bg-black p-4 text-center text-white">
        + Lançar mercadoria
      </Link>

      {pendentes.length > 0 && (
        <p className="rounded-lg border border-amber-400 bg-amber-50 p-3">
          ⚠ {pendentes.length} {pendentes.length === 1 ? 'item sem tamanho' : 'itens sem tamanho'} definido
        </p>
      )}

      <ul className="divide-y">
        {linhas.map((l) => (
          <li key={l.id} className="flex items-center justify-between py-3">
            <span>
              {l.tipo} · {l.marca} · {l.tamanho ?? '—'}
            </span>
            <span className="text-right">
              R$ {l.preco.toFixed(2)}<br />
              <span className={`text-sm ${l.saldo === 0 ? 'text-red-500' : 'text-neutral-500'}`}>
                {l.saldo} un
              </span>
            </span>
          </li>
        ))}
      </ul>

      {linhas.length === 0 && (
        <p className="text-neutral-500">Nenhum item em estoque. Comece lançando a mercadoria.</p>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Verify the full loading flow**

Run `npm run dev`, go to Estoque → Lançar mercadoria. Pick a brand, pick "Camiseta", tick "Carga inicial", then enter three rows in a row: `M / 89,90 / 1`, `G / 89,90 / 3`, `P / 109,90 / 1`.
Expected: each row appears under "Lançadas agora" without the brand or type resetting; the stock list then shows three lines with balances 1, 3 and 1.

- [ ] **Step 5: Verify the ledger recorded it as initial load**

In the SQL editor:
```sql
select tipo, quantidade, saldo_apos from public.movimentos_estoque order by criado_em desc limit 3;
```
Expected: three rows of type `inventario_inicial`.

- [ ] **Step 6: Verify the price suggestion**

Untick "Carga inicial", leave the price empty and type `39,81` in the cost field.
Expected: the "Sugerir preço (margem 120%)" button appears; tapping it fills the price with `89,90` — the same result the unit tests in Task 8 assert. Typing over it must still work.

- [ ] **Step 7: Commit point** *(owner triggers)*

```bash
git add src/actions/estoque.ts "src/app/(app)/estoque"
git commit -m "feat: manual stock entry with bulk mode and stock list"
```

---

### Task 14: Sale screen

**Files:**
- Create: `src/actions/vendas.ts`
- Create: `src/app/(app)/page.tsx` (replace the placeholder), `src/app/(app)/TelaVenda.tsx`

**Interfaces:**
- Consumes: `registrar_venda` RPC (Task 10), `listarEstoque` (Task 13), `ordenarTamanhos` (Task 9)
- Produces:
  - `type ItemCarrinho = {itemId: string, rotulo: string, preco: number, quantidade: number, desconto: number}`
  - `finalizarVenda(itens: ItemCarrinho[], formaPagamento: 'pix'|'dinheiro'|'cartao'): Promise<{erro?: string, vendaId?: string}>`

- [ ] **Step 1: Write the sale action**

```typescript
// src/actions/vendas.ts
'use server'

import { revalidatePath } from 'next/cache'
import { criarClienteServidor } from '@/lib/supabase/server'

export type ItemCarrinho = {
  itemId: string
  rotulo: string
  preco: number
  quantidade: number
  desconto: number
}

export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao'

export async function finalizarVenda(
  itens: ItemCarrinho[],
  formaPagamento: FormaPagamento,
): Promise<{ erro?: string; vendaId?: string }> {
  if (itens.length === 0) return { erro: 'Adicione ao menos uma peça.' }

  const supabase = await criarClienteServidor()

  const { data, error } = await supabase.rpc('registrar_venda', {
    p_itens: itens.map((i) => ({
      item_id: i.itemId,
      quantidade: i.quantidade,
      preco_unitario: i.preco,
      desconto_unitario: i.desconto,
    })),
    p_forma_pagamento: formaPagamento,
  })

  if (error) {
    // The saldo >= 0 CHECK is the only constraint a normal sale can hit.
    const semEstoque = error.message.includes('saldo')
    return { erro: semEstoque ? 'Estoque insuficiente para esta venda.' : 'Não foi possível registrar a venda.' }
  }

  revalidatePath('/')
  revalidatePath('/estoque')
  revalidatePath('/historico')
  return { vendaId: data as string }
}
```

- [ ] **Step 2: Write the sale screen**

```tsx
// src/app/(app)/page.tsx
import { listarEstoque } from '@/actions/estoque'
import { listarMarcas } from '@/actions/catalogo'
import { TelaVenda } from './TelaVenda'

export default async function VendaPage() {
  const [linhas, marcas] = await Promise.all([listarEstoque(), listarMarcas()])
  return <TelaVenda linhas={linhas} marcas={marcas} />
}
```

```tsx
// src/app/(app)/TelaVenda.tsx
'use client'

import { useMemo, useState } from 'react'
import { finalizarVenda, type ItemCarrinho, type FormaPagamento } from '@/actions/vendas'
import { ordenarTamanhos } from '@/lib/tamanhos'
import type { LinhaEstoque } from '@/actions/estoque'
import type { Marca } from '@/actions/catalogo'

export function TelaVenda({ linhas, marcas }: { linhas: LinhaEstoque[]; marcas: Marca[] }) {
  const [marcaId, setMarcaId] = useState<string | null>(null)
  const [tamanho, setTamanho] = useState<string | null>(null)
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([])
  const [mostrarDesconto, setMostrarDesconto] = useState(false)
  const [desconto, setDesconto] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const tamanhosDaMarca = useMemo(() => {
    const encontrados = linhas.filter((l) => l.marcaId === marcaId).map((l) => l.tamanho)
    return ordenarTamanhos([...new Set(encontrados)])
  }, [linhas, marcaId])

  const disponiveis = useMemo(
    () => linhas.filter((l) => l.marcaId === marcaId && l.tamanho === tamanho),
    [linhas, marcaId, tamanho],
  )

  const totalBruto = carrinho.reduce((s, i) => s + i.preco * i.quantidade, 0)
  const totalDesconto = carrinho.reduce((s, i) => s + i.desconto * i.quantidade, 0)

  function adicionar(linha: LinhaEstoque) {
    setCarrinho((c) => {
      const existente = c.find((i) => i.itemId === linha.id)
      if (existente) {
        return c.map((i) =>
          i.itemId === linha.id ? { ...i, quantidade: i.quantidade + 1 } : i,
        )
      }
      return [...c, {
        itemId: linha.id,
        rotulo: `${linha.tipo} ${linha.marca} ${linha.tamanho ?? ''}`.trim(),
        preco: linha.preco,
        quantidade: 1,
        desconto: 0,
      }]
    })
  }

  async function concluir(forma: FormaPagamento) {
    setSalvando(true)
    setErro('')

    // A single discount on the sale is spread over the items proportionally,
    // so venda_itens keeps a per-line figure without asking the operator to do
    // arithmetic at the counter.
    const valorDesconto = Number(desconto.replace(',', '.')) || 0
    const itens = carrinho.map((i) => ({
      ...i,
      desconto: valorDesconto > 0 && totalBruto > 0
        ? Number(((i.preco * i.quantidade / totalBruto) * valorDesconto / i.quantidade).toFixed(2))
        : 0,
    }))

    const r = await finalizarVenda(itens, forma)
    setSalvando(false)

    if (r.erro) return setErro(r.erro)
    setCarrinho([])
    setDesconto('')
    setMostrarDesconto(false)
    setMarcaId(null)
    setTamanho(null)
  }

  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 font-semibold">Marca</h2>
        <div className="flex flex-wrap gap-2">
          {marcas.map((m) => (
            <button key={m.id}
              onClick={() => { setMarcaId(m.id); setTamanho(null) }}
              className={`rounded-full border px-5 py-3 text-lg ${marcaId === m.id ? 'bg-black text-white' : ''}`}>
              {m.nome}
            </button>
          ))}
        </div>
      </section>

      {marcaId && (
        <section>
          <h2 className="mb-2 font-semibold">Tamanho</h2>
          <div className="flex flex-wrap gap-2">
            {tamanhosDaMarca.map((t) => (
              <button key={t ?? 'pendente'} onClick={() => setTamanho(t)}
                className={`rounded-full border px-5 py-3 text-lg ${tamanho === t ? 'bg-black text-white' : ''}`}>
                {t ?? 'sem tamanho'}
              </button>
            ))}
          </div>
        </section>
      )}

      {marcaId && tamanho !== null && (
        <section>
          <h2 className="mb-2 font-semibold">Peça</h2>
          <ul className="divide-y">
            {disponiveis.map((l) => (
              <li key={l.id}>
                <button onClick={() => adicionar(l)} className="flex w-full items-center justify-between py-4">
                  <span className="text-lg">{l.tipo}</span>
                  <span className="text-lg">
                    R$ {l.preco.toFixed(2)}
                    <span className="ml-2 text-sm text-neutral-500">{l.saldo} un</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {disponiveis.length === 0 && <p className="text-neutral-500">Nada nesse tamanho.</p>}
        </section>
      )}

      {carrinho.length > 0 && (
        <section className="sticky bottom-0 space-y-3 border-t bg-white p-4">
          <ul className="space-y-1">
            {carrinho.map((i) => (
              <li key={i.itemId} className="flex justify-between">
                <span>{i.quantidade}× {i.rotulo}</span>
                <span>R$ {(i.preco * i.quantidade).toFixed(2)}</span>
              </li>
            ))}
          </ul>

          {mostrarDesconto ? (
            <input value={desconto} onChange={(e) => setDesconto(e.target.value)} inputMode="decimal"
              placeholder="Desconto em R$" className="w-full rounded-lg border p-4 text-lg" />
          ) : (
            <button onClick={() => setMostrarDesconto(true)} className="text-sm text-neutral-500">
              + Aplicar desconto
            </button>
          )}

          <p className="text-xl font-semibold">
            Total: R$ {(totalBruto - (Number(desconto.replace(',', '.')) || totalDesconto)).toFixed(2)}
          </p>

          <div className="grid grid-cols-3 gap-2">
            {(['pix', 'dinheiro', 'cartao'] as const).map((forma) => (
              <button key={forma} onClick={() => concluir(forma)} disabled={salvando}
                className="rounded-lg bg-black p-4 text-white capitalize disabled:opacity-50">
                {forma === 'cartao' ? 'Cartão' : forma}
              </button>
            ))}
          </div>

          {erro && <p className="text-red-600">{erro}</p>}
        </section>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Verify the three-tap sale**

Run `npm run dev`. With stock loaded from Task 13: tap the brand, tap `G`, tap the piece, then tap `Pix`.
Expected: the cart clears, and Estoque shows the balance reduced by one.

- [ ] **Step 4: Verify the discount**

Sell one piece, tap "Aplicar desconto", enter `10`, finish with `Dinheiro`. Then in the SQL editor:
```sql
select total_bruto, desconto_total, total_liquido, forma_pagamento
from public.vendas order by criado_em desc limit 1;
```
Expected: `desconto_total = 10.00` and `total_liquido = total_bruto - 10`.

- [ ] **Step 5: Verify stock cannot go negative**

Sell more pieces than the balance by tapping the same item repeatedly.
Expected: "Estoque insuficiente para esta venda." and the balance unchanged.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add src/actions/vendas.ts "src/app/(app)/page.tsx" "src/app/(app)/TelaVenda.tsx"
git commit -m "feat: sale screen with discount and payment methods"
```

---

### Task 15: Register-and-sell

**Files:**
- Modify: `src/app/(app)/TelaVenda.tsx` (add the inline creation panel)
- Modify: `src/app/(app)/page.tsx` (pass `tipos` down)

**Interfaces:**
- Consumes: `entradaManual` (Task 13), `listarTipos` (Task 12)
- Produces: no new exports; the sale screen gains a "Não achei a peça" path

- [ ] **Step 1: Pass the garment types into the screen**

```tsx
// src/app/(app)/page.tsx
import { listarEstoque } from '@/actions/estoque'
import { listarMarcas, listarTipos } from '@/actions/catalogo'
import { TelaVenda } from './TelaVenda'

export default async function VendaPage() {
  const [linhas, marcas, tipos] = await Promise.all([listarEstoque(), listarMarcas(), listarTipos()])
  return <TelaVenda linhas={linhas} marcas={marcas} tipos={tipos} />
}
```

- [ ] **Step 2: Add the inline creation panel**

Add to the `TelaVenda` props and state:

```tsx
import { entradaManual } from '@/actions/estoque'
import type { TipoPeca } from '@/actions/catalogo'
import { useRouter } from 'next/navigation'

export function TelaVenda({
  linhas, marcas, tipos,
}: { linhas: LinhaEstoque[]; marcas: Marca[]; tipos: TipoPeca[] }) {
  const router = useRouter()
  const [criando, setCriando] = useState(false)
  const [novoTipoId, setNovoTipoId] = useState('')
  const [novoPreco, setNovoPreco] = useState('')
  // …existing state…
```

and this block after the "Peça" section:

```tsx
      {marcaId && tamanho !== null && (
        criando ? (
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="font-semibold">Cadastrar peça e vender</h2>

            <div className="flex flex-wrap gap-2">
              {tipos.map((t) => (
                <button key={t.id} onClick={() => setNovoTipoId(t.id)}
                  className={`rounded-full border px-4 py-2 ${novoTipoId === t.id ? 'bg-black text-white' : ''}`}>
                  {t.nome}
                </button>
              ))}
            </div>

            <input value={novoPreco} onChange={(e) => setNovoPreco(e.target.value)} inputMode="decimal"
              placeholder="Preço" className="w-full rounded-lg border p-4 text-lg" />

            <button
              disabled={!novoTipoId || !novoPreco || salvando}
              onClick={async () => {
                setSalvando(true)
                const r = await entradaManual({
                  marcaId: marcaId!,
                  tipoId: novoTipoId,
                  tamanho,
                  preco: Number(novoPreco.replace(',', '.')),
                  quantidade: 1,
                  tipoMovimento: 'entrada_manual',
                })
                setSalvando(false)
                if (r.erro) return setErro(r.erro)

                // The new line must reach the client before it can be sold;
                // refresh re-runs the Server Component that loaded the stock.
                setCriando(false)
                setNovoPreco('')
                router.refresh()
              }}
              className="w-full rounded-lg bg-black p-4 text-lg text-white disabled:opacity-50">
              Cadastrar e voltar
            </button>
          </section>
        ) : (
          <button onClick={() => setCriando(true)} className="w-full rounded-lg border p-3 text-neutral-600">
            Não achei a peça — cadastrar agora
          </button>
        )
      )}
```

- [ ] **Step 3: Verify**

On the sale screen, pick a brand and a size, tap "Não achei a peça", choose a type, enter a price, confirm.
Expected: the new line appears in the list below and can be sold immediately; Estoque shows it with balance 1 and an `entrada_manual` movement.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)"
git commit -m "feat: register-and-sell from the sale screen"
```

---

### Task 16: Day history, reversal and adjustment

**Files:**
- Create: `src/app/(app)/historico/page.tsx`, `src/app/(app)/historico/ListaVendas.tsx`
- Create: `src/app/(app)/estoque/ListaEstoque.tsx`
- Modify: `src/app/(app)/estoque/page.tsx` (swap the inline list for `ListaEstoque`)
- Modify: `src/actions/vendas.ts` (add `listarVendasDoDia`, `estornarVenda`)
- Modify: `src/actions/estoque.ts` (add `ajustarSaldo`)

**Interfaces:**
- Consumes: `estornar_venda` and `ajustar_saldo` RPCs (Task 10)
- Produces:
  - `listarVendasDoDia(): Promise<VendaDoDia[]>` where `VendaDoDia = {id, hora: string, total: number, desconto: number, formaPagamento: string, status: string, itens: string[]}`
  - `estornarVenda(vendaId: string): Promise<{erro?: string}>`
  - `ajustarSaldo(itemId: string, novoSaldo: number, motivo: string): Promise<{erro?: string}>`

- [ ] **Step 1: Add the sale queries**

```typescript
// append to src/actions/vendas.ts

export type VendaDoDia = {
  id: string
  hora: string
  total: number
  desconto: number
  formaPagamento: string
  status: string
  itens: string[]
}

export async function listarVendasDoDia(): Promise<VendaDoDia[]> {
  const supabase = await criarClienteServidor()

  const inicioDoDia = new Date()
  inicioDoDia.setHours(0, 0, 0, 0)

  const { data } = await supabase
    .from('vendas')
    .select(`
      id, criado_em, total_liquido, desconto_total, forma_pagamento, status,
      venda_itens(quantidade, itens_estoque(tamanho, marcas(nome), tipos_peca(nome)))
    `)
    .gte('criado_em', inicioDoDia.toISOString())
    .order('criado_em', { ascending: false })

  type Bruto = {
    id: string; criado_em: string; total_liquido: number; desconto_total: number
    forma_pagamento: string; status: string
    venda_itens: {
      quantidade: number
      itens_estoque: { tamanho: string | null; marcas: { nome: string }; tipos_peca: { nome: string } }
    }[]
  }

  return ((data ?? []) as unknown as Bruto[]).map((v) => ({
    id: v.id,
    hora: new Date(v.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    total: Number(v.total_liquido),
    desconto: Number(v.desconto_total),
    formaPagamento: v.forma_pagamento,
    status: v.status,
    itens: v.venda_itens.map((i) =>
      `${i.quantidade}× ${i.itens_estoque.tipos_peca.nome} ${i.itens_estoque.marcas.nome} ${i.itens_estoque.tamanho ?? ''}`.trim(),
    ),
  }))
}

export async function estornarVenda(vendaId: string): Promise<{ erro?: string }> {
  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('estornar_venda', { p_venda_id: vendaId })

  if (error) {
    return { erro: error.message.includes('ja estornada')
      ? 'Esta venda já foi estornada.'
      : 'Não foi possível estornar a venda.' }
  }

  revalidatePath('/historico')
  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}
```

- [ ] **Step 2: Add the adjustment action**

```typescript
// append to src/actions/estoque.ts

export async function ajustarSaldo(
  itemId: string,
  novoSaldo: number,
  motivo: string,
): Promise<{ erro?: string }> {
  if (!Number.isInteger(novoSaldo) || novoSaldo < 0) return { erro: 'Saldo inválido.' }
  if (motivo.trim().length < 3) return { erro: 'Descreva o motivo do ajuste.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('ajustar_saldo', {
    p_item_id: itemId,
    p_novo_saldo: novoSaldo,
    p_motivo: motivo.trim(),
  })

  if (error) return { erro: 'Não foi possível ajustar o saldo.' }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}
```

- [ ] **Step 3: Write the history screen**

```tsx
// src/app/(app)/historico/page.tsx
import { listarVendasDoDia } from '@/actions/vendas'
import { ListaVendas } from './ListaVendas'

export default async function HistoricoPage() {
  const vendas = await listarVendasDoDia()
  const validas = vendas.filter((v) => v.status === 'concluida')

  const porForma = validas.reduce<Record<string, number>>((acc, v) => {
    acc[v.formaPagamento] = (acc[v.formaPagamento] ?? 0) + v.total
    return acc
  }, {})

  const total = validas.reduce((s, v) => s + v.total, 0)
  const descontos = validas.reduce((s, v) => s + v.desconto, 0)

  return (
    <div className="space-y-5">
      <section className="rounded-lg border p-4">
        <h2 className="mb-2 font-semibold">Fechamento do dia</h2>
        <ul className="space-y-1">
          {(['pix', 'dinheiro', 'cartao'] as const).map((forma) => (
            <li key={forma} className="flex justify-between capitalize">
              <span>{forma === 'cartao' ? 'Cartão' : forma}</span>
              <span>R$ {(porForma[forma] ?? 0).toFixed(2)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 flex justify-between border-t pt-2 text-lg font-semibold">
          <span>Total</span><span>R$ {total.toFixed(2)}</span>
        </p>
        {descontos > 0 && (
          <p className="text-sm text-neutral-500">Descontos concedidos: R$ {descontos.toFixed(2)}</p>
        )}
      </section>

      <ListaVendas vendas={vendas} />
    </div>
  )
}
```

```tsx
// src/app/(app)/historico/ListaVendas.tsx
'use client'

import { useState } from 'react'
import { estornarVenda, type VendaDoDia } from '@/actions/vendas'

export function ListaVendas({ vendas }: { vendas: VendaDoDia[] }) {
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  if (vendas.length === 0) return <p className="text-neutral-500">Nenhuma venda hoje.</p>

  return (
    <ul className="divide-y">
      {vendas.map((v) => (
        <li key={v.id} className="py-3">
          <div className="flex justify-between">
            <span className={v.status === 'estornada' ? 'text-neutral-400 line-through' : ''}>
              {v.hora} · {v.itens.join(', ')}
            </span>
            <span>R$ {v.total.toFixed(2)}</span>
          </div>

          {v.status === 'concluida' && (
            confirmando === v.id ? (
              <div className="mt-2 flex gap-2">
                <button
                  onClick={async () => {
                    const r = await estornarVenda(v.id)
                    setConfirmando(null)
                    if (r.erro) setErro(r.erro)
                  }}
                  className="rounded border border-red-500 px-3 py-2 text-red-600">
                  Confirmar estorno
                </button>
                <button onClick={() => setConfirmando(null)} className="rounded border px-3 py-2">
                  Cancelar
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmando(v.id)} className="mt-1 text-sm text-neutral-500">
                Estornar
              </button>
            )
          )}
        </li>
      ))}
      {erro && <p className="text-red-600">{erro}</p>}
    </ul>
  )
}
```

The reversal asks for confirmation with an inline button rather than a `confirm()` dialog — a browser modal blocks the page and is easy to mis-tap on a phone.

- [ ] **Step 4: Add the adjustment panel to the stock list**

Replace the `<ul>` in `src/app/(app)/estoque/page.tsx` with `<ListaEstoque linhas={linhas} />` and create:

```tsx
// src/app/(app)/estoque/ListaEstoque.tsx
'use client'

import { useState } from 'react'
import { ajustarSaldo, type LinhaEstoque } from '@/actions/estoque'

export function ListaEstoque({ linhas }: { linhas: LinhaEstoque[] }) {
  const [abertoId, setAbertoId] = useState<string | null>(null)
  const [novoSaldo, setNovoSaldo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function confirmar(itemId: string) {
    setSalvando(true)
    setErro('')

    const r = await ajustarSaldo(itemId, Number(novoSaldo), motivo)

    setSalvando(false)
    if (r.erro) return setErro(r.erro)

    setAbertoId(null)
    setNovoSaldo('')
    setMotivo('')
  }

  return (
    <ul className="divide-y">
      {linhas.map((l) => (
        <li key={l.id} className="py-3">
          <button
            onClick={() => { setAbertoId(abertoId === l.id ? null : l.id); setNovoSaldo(String(l.saldo)) }}
            className="flex w-full items-center justify-between">
            <span>{l.tipo} · {l.marca} · {l.tamanho ?? '—'}</span>
            <span className="text-right">
              R$ {l.preco.toFixed(2)}<br />
              <span className={`text-sm ${l.saldo === 0 ? 'text-red-500' : 'text-neutral-500'}`}>
                {l.saldo} un
              </span>
            </span>
          </button>

          {abertoId === l.id && (
            <div className="mt-3 space-y-2 rounded-lg border p-3">
              <p className="text-sm text-neutral-600">Corrigir saldo (contagem física)</p>
              <input value={novoSaldo} onChange={(e) => setNovoSaldo(e.target.value)} inputMode="numeric"
                className="w-full rounded-lg border p-3 text-lg" placeholder="Saldo real" />
              <input value={motivo} onChange={(e) => setMotivo(e.target.value)}
                className="w-full rounded-lg border p-3" placeholder="Motivo (ex.: peça danificada)" />
              <button onClick={() => confirmar(l.id)} disabled={salvando}
                className="w-full rounded-lg bg-black p-3 text-white disabled:opacity-50">
                {salvando ? 'Ajustando…' : 'Confirmar ajuste'}
              </button>
              {erro && <p className="text-red-600">{erro}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
```

The motive field is required by the RPC, not just by the UI — an adjustment without a reason is how stock discrepancies become unexplainable six months later.

- [ ] **Step 5: Verify the day close**

Make three sales with different payment methods, then open "Hoje".
Expected: each method shows its own total, and the sum matches.

- [ ] **Step 6: Verify the reversal**

Reverse one sale.
Expected: the line goes struck-through and grey, the day total drops by that amount, and the stock balance returns. Confirm in SQL:
```sql
select tipo, quantidade from public.movimentos_estoque
where tipo = 'estorno' order by criado_em desc limit 3;
```

- [ ] **Step 7: Verify the adjustment**

On Estoque, tap a line with balance 3, set the balance to 2 with the reason "contagem física", confirm.
Expected: the list shows 2, and the ledger holds an `ajuste` movement of `-1` carrying the reason. Then try confirming with an empty reason.
Expected: refused, with the balance unchanged.

- [ ] **Step 8: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/historico" "src/app/(app)/estoque" src/actions
git commit -m "feat: day history, reversal and stock adjustment"
```

---

### Task 17: Full-run verification

**Files:**
- Modify: none (verification only)

- [ ] **Step 1: Run the whole unit suite**

Run: `npm test`
Expected: PASS, all tests across `texto`, `preco`, `tamanhos`, `smoke`.

- [ ] **Step 2: Run the integration suite**

Run: `npm run test:db`
Expected: PASS, 11 tests.

- [ ] **Step 3: Production build**

Run: `npm run build`
Expected: build completes with no type errors. TypeScript failures here are real bugs — do not silence them with `any`.

- [ ] **Step 4: Deploy and smoke-test on a real phone**

Push to the branch Netlify builds, then on a phone: log in, load three stock lines through bulk mode, make a sale in three taps, apply a discount on a second sale, reverse it, and check the day close.
Expected: every step works on the actual device the store will use. Tap targets that are hard to hit here are a finding, not a nitpick.

- [ ] **Step 5: Confirm the ledger explains every balance**

```sql
select i.id,
       i.saldo,
       coalesce(sum(m.quantidade), 0) as soma_movimentos
  from public.itens_estoque i
  left join public.movimentos_estoque m on m.item_id = i.id
 group by i.id, i.saldo
having i.saldo <> coalesce(sum(m.quantidade), 0);
```
Expected: **zero rows.** Any row here means a balance changed outside the RPCs, which is the one invariant this phase exists to protect.

---

## What is NOT in this plan

Deliberately deferred, each to its own plan:

- **Phase 3 — invoice reading:** PDF upload, `unpdf` extraction, deterministic parser for the Maresia layout, Gemini fallback, review screen, brand/type alias learning, duplicate-invoice guard, pending-size assignment, merge actions.
- **Phase 4 — reports and PWA:** monthly revenue/profit, revenue by brand, best sellers, stale and low stock, CSV export, manifest and installability. (Offline selling is Phase 6, not here.)

The merge actions for brands and types (spec §6.7) belong with Phase 3, where alias learning creates the need for them. Until then, duplicates are corrected by editing the brand name or reassigning a stock line manually.
