# Vitrine Modas — Inventory Control System (Design Spec)

**Date:** 2026-08-16
**Status:** Approved design, pending implementation plan
**Author:** Claude + owner

> Written in English per the user's global convention for stored specs. A Portuguese
> summary is delivered in the conversation.

---

## 1. Problem

Vitrine Modas is a small physical clothing store. Stock is tracked on paper, which
makes it impossible to answer "what do I still have?" and "what should I reorder?"
without physically counting the racks. Restocking happens roughly every two months via
supplier invoices (NF-e / DANFE PDFs), and each shipment carries ~70 pieces across ~20
supplier product codes.

The staff needs a phone-first tool that (a) registers incoming merchandise from the
invoice PDF with as little typing as possible, and (b) makes deducting a sold item fast
enough to use at the counter during a sale.

## 2. Users and context

- **Who:** store employees (a handful, no hierarchy), sharing **one store account**.
  Since every employee would have identical permissions anyway, per-person logins would
  only add password administration without adding any access control.
  The accepted cost, weighed and confirmed by the owner: the ledger can no longer say
  *which* employee made a movement. The owner's judgement — "the worst that happens is
  someone forgets to deduct a sold piece" — is that this failure mode is about
  forgetfulness, not about accountability, so per-person attribution buys nothing here.
  The `usuario_id` column stays in the schema regardless: it costs nothing, and it is
  what a future operator selector would populate if the store ever grows into needing one.
- **Device:** phone, overwhelmingly. Installable PWA, portrait layout, large tap
  targets. No offline mode — if the internet drops, sales are written on paper and
  entered later.
- **Payments:** Pix and cash mostly, card occasionally. The system records the payment
  method but does not integrate with any payment provider.
- **Scale:** dozens of stock lines, ~70 pieces per restock, a few dozen sales per day.
  Nothing here is performance-sensitive.

## 3. The central decision: what a stock unit is

**A stock unit is `brand + garment type + size + price`.**

This is the owner's operational reality and it drives the whole design. Staff identify a
piece by its brand, its size and its price tag — never by an internal model name, and
they do not record colour when selling. Example: `Maresia · Camiseta · G · R$ 89,90`
with a balance of 3 pieces.

Consequences, accepted knowingly:

- **Colour is not tracked.** Three shirts of the same brand/size/price are one line with
  balance 3, regardless of being black, white and burgundy. The invoice's original
  description is kept on the entry movement for traceability, but colour never becomes a
  stock dimension.
- **Model name is not tracked.** Two different models that land on the same
  brand/type/size/price merge into a single line. The owner explicitly chose this after
  being shown that it removes per-model reorder insight.
- **Price is part of the identity.** Different cost from the supplier produces a
  different selling price, which naturally separates different products. Same price means
  interchangeable for sales purposes.

Rejected alternative: tracking `product → variation(size, colour)`. It is the textbook
model and gives precise reorder data, but it forces a colour choice on every sale, which
contradicts how this store actually operates.

## 4. Scope

**In scope (v1):**

- Single shared store login, created by the owner (no sign-up screen)
- Stock lines with balance, manual creation and editing (the path for pieces that arrive
  without an invoice), including a bulk mode and register-and-sell from the sale screen
- Initial stock load by physical count
- Brand registry with typo protection, garment-type dictionary with learned aliases, and
  a merge action for duplicates of either
- Sale with discount, three payment methods, and stock deduction
- Sale reversal (returns the stock) and manual balance adjustment, both logged
- Merchandise entry from supplier invoice PDFs, with mandatory human review
- Reports: daily close, monthly revenue/profit/discounts, best sellers, stale stock, low stock
- CSV export of all data (backup)
- Installable PWA

**Out of scope:**

- Offline operation and multi-device sync
- Payment gateway, fiscal document issuing (the store does not issue NF-e here)
- Customer registry, credit/instalments
- Product photos
- Barcode/QR labels (data model does not preclude adding them later)
- Supplier registry and invoice archive (explicitly dropped by the owner)
- MCP server (see §6.4)

## 5. Data model

Eight tables in Supabase Postgres. All amounts are `numeric`, never floats.

### `profiles`
Mirrors `auth.users`. `id (uuid, PK, FK auth.users)`, `nome`, `ativo`, `criado_em`.

With a single shared account this table holds one row, and every `usuario_id` in the
system points at it. Kept anyway: it is what makes `usuario_id` a real foreign key rather
than a dangling uuid, and it is the seam where per-operator attribution would attach later
without a migration.

### `marcas`
`id`, `nome` (as typed, for display), `nome_normalizado` (generated: uppercase,
unaccented, trimmed — `UNIQUE`), `cnpj_emitente` (nullable), `criado_em`.

The unique constraint sits on the normalised column, not the display one, so
`Greenish`, `greenish` and `GREENISH ` can never coexist as three brands. Near-misses
that normalisation cannot catch (`Grenish`) are handled at input time — see §6.7.

`cnpj_emitente` is how the brand is learned: the first invoice from a given issuer asks
the user to confirm the brand; from then on the CNPJ resolves it silently. There is no
supplier entity — the brand *is* the supplier for this store, since each supplier ships
exactly one brand.

### `tipos_peca`
The garment-type dictionary. `id`, `nome` (canonical, e.g. "Boardshort"), `aliases`
(`text[]`, normalised — uppercase, unaccented), `criado_em`. GIN index on `aliases`.

Suppliers name the same garment differently across invoices — `CAMISA` in one and
`CAMISETA` in another, or the model name (`BOARD OCEAN`) where the type belongs
(`boardshort`). Without a dictionary each spelling becomes its own stock line, silently
splitting one product in two. Seeded with the common Brazilian fashion-retail types
(camiseta, camisa, polo, regata, bermuda, boardshort, calça, short, blusa, vestido,
saia, moletom, jaqueta, boné) and their usual aliases; the owner edits it freely.

### `itens_estoque`
The stock unit.

| Column | Notes |
|---|---|
| `id` | PK |
| `marca_id` | FK `marcas` |
| `tipo_id` | FK `tipos_peca` — the canonical type, never the raw invoice wording |
| `tamanho` | `P`/`M`/`G`/`GG`/`38`/… — **nullable** |
| `pendente_tamanho` | true when the invoice did not disclose a size (assorted grade) |
| `preco_venda` | selling price, part of the identity |
| `custo_medio` | weighted average cost, for margin reports |
| `saldo` | integer, `CHECK (saldo >= 0)` |
| `ativo` | soft delete |

`UNIQUE NULLS NOT DISTINCT (marca_id, tipo_id, tamanho, preco_venda)`. The
`NULLS NOT DISTINCT` clause matters: without it, Postgres treats every `NULL` size as
unique, so two assorted-grade entries of the same brand/type/price would silently create
two pending lines instead of one.

### `vendas`
`id`, `criado_em`, `usuario_id`, `total_bruto`, `desconto_total`, `total_liquido`,
`forma_pagamento` (`pix` | `dinheiro` | `cartao`), `status` (`concluida` |
`estornada`), `estornada_em`, `estornada_por`.

### `venda_itens`
`id`, `venda_id`, `item_id`, `quantidade`, `preco_unitario`, `desconto_unitario`,
`custo_unitario`.

Price, discount and cost are **frozen at sale time**. Editing an item's price later must
never rewrite history — this is what makes monthly profit trustworthy.

### `movimentos_estoque`
The ledger. Every balance change writes exactly one row, in the same transaction as the
balance update.

| Column | Notes |
|---|---|
| `id` | PK |
| `item_id` | FK `itens_estoque` |
| `tipo` | `inventario_inicial` \| `entrada_nf` \| `entrada_manual` \| `venda` \| `estorno` \| `ajuste` |
| `quantidade` | signed: positive in, negative out |
| `saldo_apos` | balance after applying this movement |
| `usuario_id` | who did it |
| `venda_id` | nullable, links sale movements |
| `descricao_origem` | nullable, the raw invoice line that produced this entry |
| `nf_chave` | nullable, 44-digit NF-e access key |
| `motivo` | nullable, required for `ajuste` |
| `criado_em` | |

`nf_chave` exists for one purpose: detecting a re-imported PDF before it silently
doubles the stock. Indexed, not unique (one invoice produces many rows).

### `configuracoes`
Singleton row: `margem_padrao` (percent, e.g. `120`), `arredondamento`
(`nenhum` | `centavo_90` | `inteiro`), `atualizado_em`.

## 6. Core flows

### 6.1 Sale (the hot path — three taps)

1. **Brand** — chips of registered brands
2. **Size** — chips of sizes available for that brand
3. **Item list** — filtered lines showing `tipo · preço · saldo`; tapping adds to the cart

Then: optional quantity change, optional **discount** (a field that only opens when
tapped, storing how much was given away), payment method, confirm.

**Register-and-sell.** If the piece in hand is not in the system, a button on the search
screen creates it inline — brand, type, size, price, quantity 1 — and drops it straight
into the cart. It writes an `entrada_manual` movement followed by the sale movement, so
the ledger still explains the balance. A customer must never wait at the counter for a
catalogue gap, and this is also the everyday path for pieces bought without an invoice.

Committing a sale is one transaction: insert `vendas` + `venda_itens`, decrement each
`itens_estoque.saldo`, insert one `movimentos_estoque` row per item. Insufficient
balance aborts the whole transaction. Lines with `saldo = 0` are not selectable.

### 6.2 Merchandise entry from invoice

1. Attach **one or more PDFs** (a purchase typically arrives as ~2 invoices)
2. Extract (see §6.3) → issuer data, and per line: description, quantity, unit cost,
   size when present
3. If `nf_chave` already exists in the ledger, warn before proceeding
4. **Resolve brand and garment type** (see §6.7) — brand from the issuer, asked with
   typo protection when it cannot be derived; types against the alias dictionary
5. Compute selling price: `custo × (1 + margem/100)`, then apply the rounding rule
6. Group lines by `(marca, tipo_id, tamanho, preco)` and sum quantities
7. **Review screen** — every field editable; totals reconciled against the invoice total;
   lines without a size highlighted, unknown type terms flagged for a one-tap decision
8. Confirm → one transaction: upsert `itens_estoque`, increment balances, write
   `movimentos_estoque` rows carrying `descricao_origem` and `nf_chave`

Nothing is persisted before confirmation — the review state lives in memory. Closing the
app mid-review simply means re-attaching the PDF. The PDF itself is never stored.

**Missing size:** the item is created with `tamanho = NULL` and
`pendente_tamanho = true`. A persistent badge in the app ("N itens sem tamanho") stays
visible until someone assigns sizes. Pending items do not appear in the size-filtered
sale flow.

### 6.3 Extraction pipeline (three layers)

Analysis of a real Maresia invoice (Sand Beach Indústria de Confecções, 4 pages, 70
lines, 71 pieces) showed the DANFE text extracts in a regular, parseable shape:

```
00 6101 UN 1 39,805 39,81 39,81 4,78 12,00 ... CAMISETA SILK LOWKEY
PRETO M
GEOFV-4078
10003273
61091000
```

**Layer 1 — deterministic.** Regex over the extracted text for known issuer layouts.
Size comes from the trailing token matched against a known size list (letters and
numbers). Garment type comes from the leading word of the description. Free, instant,
no hallucination. Covers the store's main supplier.

**Layer 2 — Gemini.** For unknown layouts, the PDF goes to the model with a fixed
`responseSchema`, so the output shape is identical regardless of visual layout. The
DANFE product table is a regulated structure (`CÓD. PROD`, `DESCRIÇÃO`, `NCM/SH`,
`CFOP`, `UNID`, `QUANT`, `VALOR UNITÁRIO`, `VALOR TOTAL`), so only the rendering varies
between issuers. The model also resolves size formats that vary per supplier
(`TAM: G`, `TAM.M`, trailing `42`).

**Layer 3 — human review.** Always. Nothing reaches the stock table without an explicit
confirmation, in either path.

Cost note: at roughly one restock every two months, and with layer 1 handling the main
supplier without any API call, usage stays far inside the Gemini free tier.

### 6.4 Why no MCP server

The owner initially proposed an MCP server driving invoice ingestion. Rejected because
MCP requires a client (Claude Desktop/Code) on a computer, which would make merchandise
entry depend on the owner rather than on any employee with a phone — the opposite of the
goal. The extraction logic is nevertheless isolated in `lib/nf/` with no framework
coupling, so wrapping it in an MCP server later is a small, additive change.

### 6.5 Reversal and adjustment

- **Reversal:** open a sale from the day's history, reverse it. Balances are returned,
  `estorno` movements are written, the sale is marked `estornada` and excluded from
  revenue. History is never deleted.
- **Adjustment:** on a stock line, set the true balance and give a reason. Writes an
  `ajuste` movement with the delta. This is how physical counts get reconciled.

### 6.6 Price changes

Editing a line's price keeps its balance. If the new price collides with an existing
line of the same brand/type/size, the system offers to merge them (balances add, costs
weight-average). Past sales are untouched because they carry frozen prices.

### 6.7 Resolving brands and garment types

Both follow the same principle: **the system proposes, the user decides once, the system
remembers forever.** Fragmentation is the enemy in both cases — a duplicated brand or
type splits one product's balance into two lines that never reconcile.

#### Brand

The brand is derived from the issuer: CNPJ already seen → resolved silently; otherwise
from the e-mail domain (`corporativomrs@maresia.com.br` → Maresia) or the company name,
proposed for confirmation. On confirmation the CNPJ is stored on the brand, so the
question is asked once per supplier, ever.

When nothing can be derived, the review screen asks for the brand with a text field that
**guards against typos**: as the user types, the input is normalised and compared against
existing brands by edit distance. A close-but-not-exact match interrupts before a new
brand is created:

```
Marca: grenish
   ⚠ Você quis dizer "Greenish"?     [Sim, é essa]   [Não, criar "Grenish"]
```

Creating a new brand is always possible — the prompt never blocks, it only makes the
duplicate visible at the moment it would be created, which is the only moment it is cheap
to avoid. With a handful of brands, the comparison runs on the device and is instant; no
database extension needed. The same guarded field is used in manual stock entry (§6.8),
since a typo there causes exactly the same split.

#### Garment type

For each invoice line, the extracted type term is normalised (uppercase, unaccented) and
looked up in `tipos_peca.aliases`.

- **Known alias** → resolved silently, no user interaction.
- **Unknown term** → the AI proposes the closest canonical type and the review screen
  asks once: *"`BOARD OCEAN` — is this a Boardshort?"* with `[yes]`, `[pick another
  type]`, `[create new type]`. Confirming appends the term to that type's `aliases`, so
  the question never appears again for that term — on this invoice or any future one.

The AI proposes; it never decides. A wrong merge is destructive and silent: once two
garment types share a stock line, the original distinction is gone and balances cannot be
separated again. One tap per novel term, once in its lifetime, buys certainty. Sizing the
cost honestly: a supplier's catalogue produces a handful of new terms per season, not per
invoice.

#### Merging after the fact

Prevention is not enough; the mistake needs a cure. A merge action exists for **both**
brands and types: it reassigns every stock line from the duplicate to the survivor, sums
the balances of lines that become identical under the new key, weight-averages their
costs, and repoints ledger history so past movements still explain the current balance.

### 6.8 Manual stock entry

Not every piece arrives with an invoice, so manual entry is a first-class path, not a
fallback. The form asks for brand, garment type, size, quantity, selling price and,
optionally, unit cost. Brand and type use the same guarded inputs as §6.7 — typo
suggestion on the brand, dictionary lookup on the type — because a split caused by manual
typing is indistinguishable from one caused by a supplier's spelling. It writes an
`entrada_manual` movement, identical in every respect to an invoice entry except for its
origin.

Cost is optional because a piece bought without an invoice may have no recorded cost —
but when it is left blank, profit for that line is unknowable. The margin reports
therefore separate revenue from profit and flag stock with unknown cost rather than
silently reporting it as pure profit.

**Bulk mode.** Entering dozens of lines one form at a time is the difference between a
system that gets adopted and one that does not. Brand and garment type are pinned at the
top and stay put; below them, each row is just size, price and quantity, added in
sequence without leaving the screen or re-selecting anything. Changing brand or type is
one tap when the rack changes.

This path is built in Phase 2 and is what makes the store usable before invoice reading
exists at all.

### 6.9 Initial stock load

The store's existing racks have no reliable paperwork — invoices for older pieces likely
cannot be found. The load is therefore a **physical count**, done through bulk manual
entry (§6.8) and written as `inventario_inicial` movements, which keeps it distinguishable
from later entries in the ledger.

Reconstructing history from old invoices was considered and rejected: it would require
knowing *what was sold* over past months, which nobody recorded and which cannot be
derived. What sits on the rack, by contrast, is countable today.

The accepted consequence, confirmed by the owner: **pieces loaded this way carry no cost,
so their profit is unknowable.** Revenue is unaffected — "Maresia sold R$ 3,000 this
month" remains exact, because it depends only on sale prices. Profit reporting simply
excludes what it cannot compute and says so, instead of assuming a margin. As old stock
sells through and new stock arrives by invoice, the gap closes on its own.

Because it needs no invoice reader, this fits entirely in Phase 2 — the store can load
its racks and start operating without waiting for Phase 3.

## 7. Reports

- **Daily close** — totals split by Pix / cash / card, gross, discounts, net. Built for
  reconciling the till at closing time.
- **Month** — revenue, cost of goods sold, gross profit, total discounts given. Lines
  whose cost is unknown (manual entry or initial load without a cost) are counted in
  revenue and listed apart, never treated as pure profit. During the first months, when
  most stock came from the physical count, revenue is the reliable number and profit is
  partial by construction.
- **Revenue by brand** — "Maresia sold R$ 3,000 this month". Exact from day one, since it
  depends only on sale prices, not on cost.
- **Best sellers** — by brand and by stock line.
- **Stale stock** — lines with no sale in N days.
- **Low stock** — balance at or below a threshold.
- **CSV export** — every table, one click. This is the backup strategy, since the
  Supabase free plan offers no convenient restore.

## 8. Technology

Versions confirmed against current documentation on 2026-08-16 (Context7):

| Component | Choice | Constraint |
|---|---|---|
| Framework | **Next.js 16.x** (App Router, Server Actions) | Node ≥ 20.9, TypeScript ≥ 5.1, React 19. Turbopack is the default for `dev` and `build` |
| Styling | Tailwind CSS | mobile-first |
| Database / Auth / | **Supabase** (Postgres + Auth) | `@supabase/ssr` with `createServerClient` / `createBrowserClient`, cookie sessions refreshed in middleware via `getClaims()`; publishable/secret key naming |
| AI | **Gemini** via `@google/genai` | `files.upload()` + `responseSchema` for structured extraction; free tier |
| PDF text | **`unpdf`** — `extractText(buffer, { mergePages: false })` | serverless build of PDF.js with the worker inlined, so it runs inside a Netlify function with no external worker file. Per-page output is what the deterministic parser consumes |
| Hosting | **Netlify** free plan | commercial use permitted (only reselling hosting is barred) |

**Free-tier headroom** (monthly): 125k function invocations vs. ~7.5k estimated; 100 GB
bandwidth vs. under 1 GB; 300 build minutes vs. ~40. The only limit reachable is build
minutes, and only during development — mitigated by building locally before deploying.
Supabase's free plan pauses a project after ~7 days of inactivity, which daily store use
never triggers.

## 9. Security

- Supabase Auth, email + password, **one shared store account**. **No public sign-up
  screen exists** — the account is created by the owner in the Supabase dashboard, which
  is what guarantees only store staff ever get in. A `profiles` row is created
  automatically by a database trigger on `auth.users` insert.
- Because the credential is shared, it must be **changed when an employee leaves**. That
  is the operational trade-off of a single account, and it is the owner's to manage; the
  system has no way to detect it.
- **RLS enabled on every table.** Policy: `authenticated` may read and write; `anon` has
  no access at all. This matches the "everyone can do everything" decision while still
  blocking the unauthenticated internet.
- The Gemini API key lives only in Netlify server environment variables and is never
  exposed to the client. The PDF is processed server-side.
- Every mutation records `usuario_id` and a timestamp. With one shared account the id is
  constant, so **the timestamp is the forensic value**: it still answers "when did this
  balance change, and against which sale?", which is what reconciling a wrong count
  actually needs. Deletion is soft wherever history matters.

## 10. Phases

Each phase ends with something demonstrable; the store starts using the system at the
end of Phase 2.

- **Phase 0 — Foundation.** Next.js 16 + TypeScript + Tailwind, Supabase project,
  Netlify deploy pipeline live, environment variables wired.
- **Phase 1 — Access.** Supabase Auth, middleware session refresh, login screen, employee
  accounts, protected layout.
- **Phase 2 — Core (store goes live).** Brands with typo-guarded input, seeded
  `tipos_peca` dictionary, stock lines, manual entry with bulk mode (§6.8), **initial
  stock load** (§6.9), sale flow with discount, register-and-sell and payment method,
  reversal, manual adjustment, movement ledger.
- **Phase 3 — Invoice entry.** Multi-PDF upload, deterministic parser, Gemini fallback,
  review screen, brand and type resolution with alias learning (§6.7), duplicate-invoice
  guard, pending-size handling, merge action for brands and types.
- **Phase 4 — Reports and polish.** Reports listed in §7, CSV export, PWA manifest and
  install, empty/error states.

## 11. Open risks

1. **Deterministic parser is calibrated on one invoice.** It is proven against the Sand
   Beach/Maresia layout only. Any second supplier exercises the Gemini path until a
   sample is available. Mitigation: the review screen makes a bad extraction visible
   before it becomes stock.
2. **Assorted-grade invoices.** Sizes cannot be recovered from a document that does not
   state them; the pending-size flow is the accepted answer.
3. **Brand and type fragmentation.** Confirmed by the owner as a real occurrence (`CAMISA` vs
   `CAMISETA`; `BOARD OCEAN` vs `boardshort`; `Grenish` vs `Greenish`). Addressed
   structurally in §6.7: unique normalised brand names plus typo suggestion on input, a
   seeded alias dictionary for types, one confirmation per novel term, and a merge action
   for splits that slip through. Residual risk: an owner who taps "yes" carelessly merges
   two genuinely different garments — recoverable only by manual adjustment, since the
   ledger keeps `descricao_origem` but balances are already summed.
4. **Initial stock has no cost basis.** Accepted by the owner (§6.9). Profit reporting is
   partial until the counted stock sells through; revenue and revenue-by-brand are exact
   throughout. The risk is someone later reading a partial profit figure as a complete
   one — mitigated by labelling it in the report itself, not in documentation.
5. **Free-tier terms can change.** Netlify and Gemini terms were verified on 2026-08-16.
   Nothing in the design is locked to either: the app is standard Next.js, and the AI
   path is an isolated module.
