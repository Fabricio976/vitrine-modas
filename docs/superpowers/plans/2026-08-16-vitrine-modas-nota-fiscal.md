# Vitrine Modas — Invoice Entry Implementation Plan (Phase 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a supplier's DANFE PDF into stock lines with one human review step, without typing brand, type, size, cost or price by hand.

**Architecture:** Three layers, cheapest first. A deterministic parser reads the text `unpdf` extracts from the PDF and handles the store's main supplier at zero cost and zero latency. Gemini is called only when that parser finds nothing — an unknown issuer layout — and is forced through a fixed `responseSchema` so its output shape is identical to the parser's. Both paths converge on the same review screen, and nothing reaches the stock table without an explicit confirmation.

**Tech Stack:** `unpdf` (serverless PDF.js) · `@google/genai` (Gemini free tier) · Next.js Server Actions · Supabase RPC

**Spec:** `docs/superpowers/specs/2026-08-16-vitrine-modas-inventory-design.md` (§6.2, §6.3, §6.7)

**Depends on:** `docs/superpowers/plans/2026-08-16-vitrine-modas-core.md` — Phases 0–2 must be complete. This plan consumes `calcularPrecoVenda`, `ehTamanho`, `normalizar`, `sugerirParecido`, `lerConfiguracoes`, `dar_entrada` and the `tipos_peca` dictionary.

## Global Constraints

- **Node.js ≥ 20.9.0**, TypeScript ≥ 5.1, Next.js 16, React 19 — unchanged from the core plan.
- **The Gemini API key is server-only.** It lives in a Netlify environment variable named `GEMINI_API_KEY`, is read exclusively inside Server Actions, and never appears in a `NEXT_PUBLIC_*` name.
- **The PDF is never stored.** It is parsed in memory and discarded; only the extracted values reach the database. The spec dropped the invoice archive deliberately.
- **Nothing is written to `itens_estoque` before the user confirms.** The review state lives in the browser, not in a staging table.
- **Money parsing is pt-BR:** `39,805` is thirty-nine point eight-oh-five. A parser that reads it as 39805 would create a stock line priced in the tens of thousands.
- **Never run `git commit` without the owner's explicit request.**

---

## File Structure

```
src/
├── lib/nf/
│   ├── numero.ts           # pt-BR number parsing
│   ├── parser-danfe.ts     # deterministic item extraction
│   ├── cabecalho.ts        # issuer, access key, invoice total
│   ├── interpretar.ts      # description → garment type + size
│   ├── agrupar.ts          # lines → stock lines with prices
│   ├── gemini.ts           # fallback extraction
│   └── index.ts            # orchestrator: pdf buffer → review lines
├── actions/
│   └── nota.ts             # server actions: analisar, importar, aprender alias
└── app/(app)/nota/
    ├── page.tsx            # upload
    └── Conferencia.tsx     # review screen
supabase/migrations/
    └── <ts>_rpc_nota.sql   # importar_nota, aprender_alias, fundir_marca, fundir_tipo
tests/
├── fixtures/danfe-maresia.txt
└── unit/nf/{numero,parser-danfe,cabecalho,interpretar,agrupar}.test.ts
```

Each module in `src/lib/nf/` is pure: text in, data out, no Supabase and no framework. That is what lets the parser be tested against the real invoice text without a database, and what would let the whole folder be wrapped in an MCP server later (spec §6.4) without touching anything else.

---

### Task 1: pt-BR number parsing

**Files:**
- Create: `src/lib/nf/numero.ts`
- Test: `tests/unit/nf/numero.test.ts`

**Interfaces:**
- Produces: `numeroBr(txt: string): number | null`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/nf/numero.test.ts
import { describe, it, expect } from 'vitest'
import { numeroBr } from '@/lib/nf/numero'

describe('numeroBr', () => {
  it('lê valor unitário com três casas', () => {
    expect(numeroBr('39,805')).toBe(39.805)
  })

  it('lê valor com separador de milhar', () => {
    expect(numeroBr('4.070,05')).toBe(4070.05)
  })

  it('lê inteiro sem decimais', () => {
    expect(numeroBr('1')).toBe(1)
  })

  it('devolve null para texto que não é número', () => {
    expect(numeroBr('CAMISETA')).toBeNull()
    expect(numeroBr('')).toBeNull()
  })

  it('não confunde ponto decimal inglês com milhar', () => {
    // A DANFE never writes 39.805 meaning 39805 — the thousands separator
    // always comes with a decimal comma. Reading it as 39.805 is correct.
    expect(numeroBr('39.805')).toBe(39.805)
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- numero`
Expected: FAIL, cannot resolve `@/lib/nf/numero`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/nf/numero.ts

/**
 * Parses a Brazilian-formatted number.
 *
 * Rule: if a comma is present it is the decimal separator and dots are
 * thousands separators. With no comma, a dot is decimal — a DANFE writes
 * thousands only alongside cents ("4.070,05"), never bare.
 */
export function numeroBr(txt: string): number | null {
  const limpo = txt.trim()
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(\.\d+)?$/.test(limpo)) return null

  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo

  const n = Number(normalizado)
  return Number.isFinite(n) ? n : null
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- numero`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/numero.ts tests/unit/nf/numero.test.ts
git commit -m "feat: pt-BR number parsing"
```

---

### Task 2: Deterministic DANFE item parser

**Files:**
- Create: `tests/fixtures/danfe-maresia.txt`
- Create: `src/lib/nf/parser-danfe.ts`
- Test: `tests/unit/nf/parser-danfe.test.ts`

**Interfaces:**
- Consumes: `numeroBr` (Task 1)
- Produces:
  - `type ItemNota = {descricao: string, quantidade: number, valorUnitario: number, valorTotal: number, codigoProduto: string | null, ncm: string | null}`
  - `parsearItensDanfe(texto: string): ItemNota[]`

- [ ] **Step 1: Create the fixture from the real invoice**

```text
// tests/fixtures/danfe-maresia.txt
DADOS DO PRODUTO/SERVIÇO
DESCRIÇÃO DO PRODUTO/SERVIÇOCOD. NCM CFOP UNID. QUANT. VALOR VALOR B.CALC. ICMS VALOR ICMS VALOR IPI ALIQUOTAS
ICMS IPIPROD. SH
VALOR APROX.
DOS TRIBUTOSUNITARIO  TOTALCST
00 6101 UN 1 39,805 39,81 39,81 4,78 12,000,00 0,000 0,00CAMISETA SILK LOWKEY
PRETO M
GEOFV-4078
10003273 61091000
00 6101 UN 1 39,805 39,81 39,81 4,78 12,000,00 0,000 0,00CAMISETA SILK LOWKEY
PRETO G
GEOFV-4078
10003273 61091000
00 6101 UN 1 39,805 39,81 39,81 4,77 12,000,00 0,000 0,00CAMISETA SILK LOWKEY
BRANCO G
GEOFV-4078
10003273 61091000
00 6101 UN 1 39,805 39,81 39,81 4,78 12,000,00 0,000 0,00CAMISETA SILK LOWKEY
BORDO FIGO G
GEOFV-4078
10003273 61091000
00 6101 UN 1 42,655 42,66 42,66 5,12 12,000,00 0,000 0,00CAMISETA SILK FLAT PRETO
P
GEOFV-4078
10003277 61091000
00 6101 UN 1 42,655 42,66 42,66 5,12 12,000,00 0,000 0,00CAMISETA SILK FLAT
BAUNILHA M
GEOFV-4078
10003277 61091000
00 6101 UN 1 42,655 42,66 42,66 5,12 12,000,00 0,000 0,00CAMISETA SILK FLAT
MARROM EXPRESSO M
GEOFV-4078
10003277 61091000
00 6101 UN 1 42,655 42,66 42,66 5,12 12,000,00 0,000 0,00CAMISETA SILK FLAT AZUL
NAVY G
GEOFV-4078
10003277 61091000
00 6101 UN 1 48,355 48,36 48,36 5,81 12,000,00 0,000 0,00CAMISETA SILK SURF
REPUBLIC PRETO P
GEOFV-4078
10123598 61091000
DADOS ADICIONAIS
```

This is verbatim output from `unpdf` on the owner's real invoice (NF-e 392.028, Sand Beach Indústria de Confecções, 2026-07-08). Notice the line breaks fall wherever the PDF column ended — `CAMISETA SILK FLAT PRETO` / `P` splits mid-size, and `CAMISETA SILK SURF` / `REPUBLIC PRETO P` splits mid-name. The parser must join before interpreting anything.

**Correction (2026-08-18):** an earlier version of this fixture put `codigoProduto` and `ncm` on two separate lines instead of one (`10003273\n61091000`). That version was never actually re-verified against a fresh `unpdf` run — it matched only itself, so `parsearItensDanfe`'s tests passed while silently failing to strip the codes from `descricao` on the real PDF, which broke size detection for every line in Task 8/10's review screen (traced there in `estoque/nota`, 2026-08-18 session). The fixture above is the corrected, truly-verbatim text; the parser in Step 3 below now accepts codes on one line (real format) or two (defensive fallback).

- [ ] **Step 2: Write the failing tests**

```typescript
// tests/unit/nf/parser-danfe.test.ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearItensDanfe } from '@/lib/nf/parser-danfe'

const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')

describe('parsearItensDanfe', () => {
  const itens = parsearItensDanfe(texto)

  it('encontra todos os itens da página', () => {
    expect(itens).toHaveLength(9)
  })

  it('junta a descrição quebrada entre linhas', () => {
    expect(itens[0].descricao).toBe('CAMISETA SILK LOWKEY PRETO M')
    expect(itens[4].descricao).toBe('CAMISETA SILK FLAT PRETO P')
    expect(itens[8].descricao).toBe('CAMISETA SILK SURF REPUBLIC PRETO P')
  })

  it('lê quantidade e valores', () => {
    expect(itens[0].quantidade).toBe(1)
    expect(itens[0].valorUnitario).toBe(39.805)
    expect(itens[0].valorTotal).toBe(39.81)
    expect(itens[8].valorUnitario).toBe(48.355)
  })

  it('separa código do produto e NCM', () => {
    expect(itens[0].codigoProduto).toBe('10003273')
    expect(itens[0].ncm).toBe('61091000')
    expect(itens[8].codigoProduto).toBe('10123598')
  })

  it('descarta a referência do pedido', () => {
    // GEOFV-4078 repeats on all 71 lines of the real invoice: it is the order
    // reference, not the manufacturer and not part of the description.
    for (const item of itens) {
      expect(item.descricao).not.toContain('GEOFV')
    }
  })

  it('não trata linhas de cabeçalho como item', () => {
    for (const item of itens) {
      expect(item.descricao).not.toContain('DESCRIÇÃO DO PRODUTO')
      expect(item.descricao).not.toContain('DADOS ADICIONAIS')
    }
  })

  it('devolve lista vazia para texto de layout desconhecido', () => {
    expect(parsearItensDanfe('qualquer coisa\noutra linha')).toEqual([])
  })
})
```

The empty-list case is what triggers the Gemini fallback in Task 7 — it is a contract, not an edge case.

- [ ] **Step 3: Run to verify failure**

Run: `npm test -- parser-danfe`
Expected: FAIL, cannot resolve `@/lib/nf/parser-danfe`.

- [ ] **Step 4: Implement**

```typescript
// src/lib/nf/parser-danfe.ts
import { numeroBr } from './numero'

export type ItemNota = {
  descricao: string
  quantidade: number
  valorUnitario: number
  valorTotal: number
  codigoProduto: string | null
  ncm: string | null
}

// CST, CFOP, unit, quantity, unit price, total price, then whatever the PDF
// glued on after: more fiscal figures and the start of the description.
const INICIO_ITEM = /^(\d{2})\s+(\d{4})\s+([A-Z]{2,3})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*(.*)$/
const REFERENCIA_PEDIDO = /^[A-Z]{2,}-\s?\w+$/
const OITO_DIGITOS = /^\d{8}$/
// The real PDF glues both codes onto one line, space-separated; some exports
// split them onto two lines. Accept both — see the Task 2 correction note above.
const DOIS_OITO_DIGITOS = /^(\d{8})\s+(\d{8})$/

export function parsearItensDanfe(texto: string): ItemNota[] {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim())
  const itens: ItemNota[] = []

  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(INICIO_ITEM)
    if (!m) continue

    const quantidade = numeroBr(m[4])
    const valorUnitario = numeroBr(m[5])
    const valorTotal = numeroBr(m[6])
    if (quantidade === null || valorUnitario === null || valorTotal === null) continue

    // Strip the trailing fiscal figures that got glued to the description:
    // "...0,000 0,00CAMISETA SILK LOWKEY" → "CAMISETA SILK LOWKEY"
    const partes: string[] = []
    const inicioDescricao = m[7].replace(/^[\d.,\s]+/, '').trim()
    if (inicioDescricao) partes.push(inicioDescricao)

    const codigos: string[] = []

    // Continuation lines run until the product code / NCM pair closes the block.
    for (let j = i + 1; j < linhas.length; j++) {
      const linha = linhas[j]

      if (!linha || INICIO_ITEM.test(linha)) break
      if (REFERENCIA_PEDIDO.test(linha)) continue

      const doisCodigos = linha.match(DOIS_OITO_DIGITOS)
      if (doisCodigos) {
        codigos.push(doisCodigos[1], doisCodigos[2])
        i = j
        break
      }

      if (OITO_DIGITOS.test(linha)) {
        codigos.push(linha)
        if (codigos.length === 2) { i = j; break }
        continue
      }

      // A description fragment can only appear before the codes.
      if (codigos.length === 0) partes.push(linha)
      else break
    }

    const descricao = partes.join(' ').replace(/\s+/g, ' ').trim()
    if (!descricao) continue

    itens.push({
      descricao,
      quantidade,
      valorUnitario,
      valorTotal,
      codigoProduto: codigos[0] ?? null,
      ncm: codigos[1] ?? null,
    })
  }

  return itens
}
```

- [ ] **Step 5: Run to verify pass**

Run: `npm test -- parser-danfe`
Expected: PASS, 7 tests.

- [ ] **Step 6: Run against the full four-page invoice**

Extract the whole PDF to a scratch file and check the count:
```bash
node -e "import('unpdf').then(async ({extractText})=>{const fs=require('fs');const {text}=await extractText(new Uint8Array(fs.readFileSync(process.argv[1])),{mergePages:true});fs.writeFileSync('nf-completa.txt',text)})" "C:/Users/estel/Downloads/23260701755087000170550010003920281007913218.pdf"
```
Then in a Node REPL or a temporary test, run `parsearItensDanfe` over `nf-completa.txt`.
Expected: **70 items** whose quantities sum to **71** — the invoice's own footer states `PECAS: 71`. Any other number means the parser is dropping or duplicating lines, and no amount of review-screen polish compensates for that. Delete `nf-completa.txt` afterwards; the repository stores no invoice data.

- [ ] **Step 7: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/parser-danfe.ts tests/unit/nf/parser-danfe.test.ts tests/fixtures
git commit -m "feat: deterministic DANFE item parser"
```

---

### Task 3: Invoice header — issuer, brand hint, access key

**Files:**
- Create: `src/lib/nf/cabecalho.ts`
- Test: `tests/unit/nf/cabecalho.test.ts`
- Modify: `tests/fixtures/danfe-maresia.txt` (prepend the header block)

**Interfaces:**
- Consumes: `numeroBr` (Task 1)
- Produces:
  - `type CabecalhoNota = {chaveAcesso: string | null, emitente: string | null, cnpj: string | null, marcaSugerida: string | null, valorTotal: number | null}`
  - `parsearCabecalho(texto: string): CabecalhoNota`

- [ ] **Step 1: Prepend the real header to the fixture**

Add above the existing `DADOS DO PRODUTO/SERVIÇO` line:

```text
NATUREZA DA OPERAÇÃO
INSCRIÇÃO ESTADUAL INSCRIÇÃO ESTADUAL SUB. TRIBUTARIA CNPJ
CHAVE DE ACESSO0 - Entrada
1 - Saída
Nº
SÉRIE :
1
000.392.028
VENDA DE MERC.PRODUCAO PROPRIA
069850569 01.755.087/0001-70
2326  0701  7550  8700  0170  5500  1000  3920  2810  0791  3218
DOCUMENTO AUXILIAR
DA NOTA FISCAL
SAND BEACH INDUSTRIA DE CONFECCOES
LTDA
DANFE
RECEBEMOS DE SAND BEACH INDUSTRIA DE CONFECCOES LTDA OS PRODUTOS/SERVIÇOS CONSTANTES NA NOTA FISCAL INDICADA AO
LADO
RUA AFRANIO PEIXOTO, 161, 0
PARANGABA
FORTALEZA
CE
CEP: 60720690
TELEFONE: 8540126001
E-MAIL: corporativomrs@maresia.com.br
VALOR NOTA
R$ 4.070,05
```

- [ ] **Step 2: Write the failing tests**

```typescript
// tests/unit/nf/cabecalho.test.ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearCabecalho } from '@/lib/nf/cabecalho'

const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')

describe('parsearCabecalho', () => {
  const cab = parsearCabecalho(texto)

  it('monta a chave de acesso com 44 dígitos', () => {
    expect(cab.chaveAcesso).toBe('23260701755087000170550010003920281007913218')
    expect(cab.chaveAcesso).toHaveLength(44)
  })

  it('lê o CNPJ do emitente', () => {
    expect(cab.cnpj).toBe('01755087000170')
  })

  it('lê a razão social pela frase padrão do DANFE', () => {
    expect(cab.emitente).toBe('SAND BEACH INDUSTRIA DE CONFECCOES LTDA')
  })

  it('deduz a marca pelo domínio do e-mail', () => {
    // The brand appears nowhere in the item lines — only here.
    expect(cab.marcaSugerida).toBe('Maresia')
  })

  it('lê o valor total da nota', () => {
    expect(cab.valorTotal).toBe(4070.05)
  })

  it('devolve nulos sem quebrar em texto irreconhecível', () => {
    const vazio = parsearCabecalho('nada aqui')
    expect(vazio.chaveAcesso).toBeNull()
    expect(vazio.marcaSugerida).toBeNull()
  })

  it('ignora domínios genéricos de e-mail', () => {
    const t = 'E-MAIL: vendas@gmail.com'
    expect(parsearCabecalho(t).marcaSugerida).toBeNull()
  })
})
```

- [ ] **Step 3: Run to verify failure**

Run: `npm test -- cabecalho`
Expected: FAIL, cannot resolve `@/lib/nf/cabecalho`.

- [ ] **Step 4: Implement**

```typescript
// src/lib/nf/cabecalho.ts
import { numeroBr } from './numero'

export type CabecalhoNota = {
  chaveAcesso: string | null
  emitente: string | null
  cnpj: string | null
  marcaSugerida: string | null
  valorTotal: number | null
}

// Free e-mail providers say nothing about the brand.
const DOMINIOS_GENERICOS = new Set([
  'gmail', 'hotmail', 'outlook', 'yahoo', 'uol', 'bol', 'terra', 'live', 'icloud',
])

export function parsearCabecalho(texto: string): CabecalhoNota {
  return {
    chaveAcesso: extrairChave(texto),
    emitente: extrairEmitente(texto),
    cnpj: extrairCnpj(texto),
    marcaSugerida: extrairMarca(texto),
    valorTotal: extrairValorTotal(texto),
  }
}

function extrairChave(texto: string): string | null {
  // The DANFE prints the 44-digit key as eleven groups of four.
  const m = texto.match(/\b\d{4}(?:\s+\d{4}){10}\b/)
  if (m) return m[0].replace(/\s+/g, '')

  const cru = texto.match(/\b\d{44}\b/)
  return cru ? cru[0] : null
}

function extrairEmitente(texto: string): string | null {
  // "RECEBEMOS DE <razão social> OS PRODUTOS/SERVIÇOS" is boilerplate mandated
  // on every DANFE, which makes it the most reliable place to read the issuer.
  const m = texto.match(/RECEBEMOS DE\s+(.+?)\s+OS PRODUTOS/is)
  return m ? m[1].replace(/\s+/g, ' ').trim() : null
}

function extrairCnpj(texto: string): string | null {
  const m = texto.match(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/)
  return m ? m[1].replace(/\D/g, '') : null
}

function extrairMarca(texto: string): string | null {
  const m = texto.match(/E-?MAIL:\s*\S+@([a-z0-9-]+)\./i)
  if (!m) return null

  const dominio = m[1].toLowerCase()
  if (DOMINIOS_GENERICOS.has(dominio)) return null

  return dominio.charAt(0).toUpperCase() + dominio.slice(1)
}

function extrairValorTotal(texto: string): number | null {
  const m = texto.match(/VALOR NOTA\s*R\$\s*([\d.,]+)/i)
  return m ? numeroBr(m[1]) : null
}
```

- [ ] **Step 5: Run to verify pass**

Run: `npm test -- cabecalho`
Expected: PASS, 7 tests.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/cabecalho.ts tests/unit/nf/cabecalho.test.ts tests/fixtures
git commit -m "feat: DANFE header parsing with brand hint"
```

---

### Task 4: Description → garment type and size

**Files:**
- Create: `src/lib/nf/interpretar.ts`
- Test: `tests/unit/nf/interpretar.test.ts`

**Interfaces:**
- Consumes: `normalizar` (core Task 7), `ehTamanho` (core Task 9)
- Produces:
  - `type TipoComAliases = {id: string, nome: string, aliases: string[]}`
  - `type Interpretacao = {tipoId: string | null, termoTipo: string, tamanho: string | null}`
  - `interpretarDescricao(descricao: string, tipos: TipoComAliases[]): Interpretacao`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/nf/interpretar.test.ts
import { describe, it, expect } from 'vitest'
import { interpretarDescricao, type TipoComAliases } from '@/lib/nf/interpretar'

const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA', 'CAMISA', 'T-SHIRT'] },
  { id: 'tipo-board', nome: 'Boardshort', aliases: ['BOARDSHORT', 'BOARD SHORT', 'BOARD OCEAN'] },
  { id: 'tipo-calca', nome: 'Calca', aliases: ['CALCA', 'JEANS'] },
]

describe('interpretarDescricao', () => {
  it('reconhece o tipo pela primeira palavra', () => {
    const r = interpretarDescricao('CAMISETA SILK LOWKEY PRETO M', TIPOS)
    expect(r.tipoId).toBe('tipo-camiseta')
  })

  it('pega o tamanho no fim da descrição', () => {
    expect(interpretarDescricao('CAMISETA SILK LOWKEY PRETO M', TIPOS).tamanho).toBe('M')
    expect(interpretarDescricao('CAMISETA SILK FLAT AZUL NAVY G', TIPOS).tamanho).toBe('G')
  })

  it('aceita tamanho numérico', () => {
    expect(interpretarDescricao('CALCA JEANS ESCURA 42', TIPOS).tamanho).toBe('42')
  })

  it('trata CAMISA como Camiseta (decisão do lojista)', () => {
    expect(interpretarDescricao('CAMISA POLO LISTRADA G', TIPOS).tipoId).toBe('tipo-camiseta')
  })

  it('reconhece alias de duas palavras', () => {
    expect(interpretarDescricao('BOARD OCEAN AZUL GG', TIPOS).tipoId).toBe('tipo-board')
  })

  it('devolve tamanho nulo quando a descrição não traz', () => {
    const r = interpretarDescricao('CAMISETA SORTIDA', TIPOS)
    expect(r.tamanho).toBeNull()
  })

  it('não confunde a referência do pedido com tamanho', () => {
    expect(interpretarDescricao('CAMISETA SILK LOWKEY 4078', TIPOS).tamanho).toBeNull()
  })

  it('devolve o termo cru quando o tipo é desconhecido', () => {
    const r = interpretarDescricao('BONE ABA RETA UNICO', TIPOS)
    expect(r.tipoId).toBeNull()
    expect(r.termoTipo).toBe('BONE')
  })

  it('ignora acento e caixa', () => {
    expect(interpretarDescricao('camiseta básica p', TIPOS).tipoId).toBe('tipo-camiseta')
    expect(interpretarDescricao('camiseta básica p', TIPOS).tamanho).toBe('P')
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- interpretar`
Expected: FAIL, cannot resolve `@/lib/nf/interpretar`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/nf/interpretar.ts
import { normalizar } from '@/lib/texto'
import { ehTamanho } from '@/lib/tamanhos'

export type TipoComAliases = { id: string; nome: string; aliases: string[] }
export type Interpretacao = { tipoId: string | null; termoTipo: string; tamanho: string | null }

export function interpretarDescricao(
  descricao: string,
  tipos: TipoComAliases[],
): Interpretacao {
  const palavras = normalizar(descricao).split(' ').filter(Boolean)
  if (palavras.length === 0) return { tipoId: null, termoTipo: '', tamanho: null }

  // Size is the trailing token, when it is one. Everything between the type and
  // the size is colour and model name, which this store does not track.
  const ultima = palavras[palavras.length - 1]
  const tamanho = ehTamanho(ultima) ? ultima : null

  // Two-word aliases first ("BOARD OCEAN" must win over "BOARD"), longest match.
  const duasPalavras = palavras.slice(0, 2).join(' ')
  const umaPalavra = palavras[0]

  const porDuas = tipos.find((t) => t.aliases.includes(duasPalavras))
  const porUma = tipos.find((t) => t.aliases.includes(umaPalavra))
  const encontrado = porDuas ?? porUma

  return {
    tipoId: encontrado?.id ?? null,
    termoTipo: porDuas ? duasPalavras : umaPalavra,
    tamanho,
  }
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- interpretar`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/interpretar.ts tests/unit/nf/interpretar.test.ts
git commit -m "feat: interpret invoice descriptions into type and size"
```

---

### Task 5: Group into stock lines with prices

**Files:**
- Create: `src/lib/nf/agrupar.ts`
- Test: `tests/unit/nf/agrupar.test.ts`

**Interfaces:**
- Consumes: `ItemNota` (Task 2), `Interpretacao` (Task 4), `calcularPrecoVenda` (core Task 8)
- Produces:
  - `type LinhaConferencia = {chave: string, tipoId: string | null, termoTipo: string, tamanho: string | null, quantidade: number, custoUnitario: number, precoSugerido: number, origens: string[]}`
  - `agruparLinhas(itens: ItemNota[], tipos: TipoComAliases[], margem: number, arredondamento: Arredondamento): LinhaConferencia[]`

- [ ] **Step 1: Write the failing tests**

```typescript
// tests/unit/nf/agrupar.test.ts
import { describe, it, expect } from 'vitest'
import { agruparLinhas } from '@/lib/nf/agrupar'
import type { ItemNota } from '@/lib/nf/parser-danfe'
import type { TipoComAliases } from '@/lib/nf/interpretar'

const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA'] },
]

const item = (descricao: string, valorUnitario: number): ItemNota => ({
  descricao, quantidade: 1, valorUnitario, valorTotal: valorUnitario,
  codigoProduto: null, ncm: null,
})

describe('agruparLinhas', () => {
  it('junta peças de mesmo tipo, tamanho e preço somando a quantidade', () => {
    // Three G shirts of the same cost: different colours in the invoice,
    // one stock line here. This is the core decision of the whole system.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
      item('CAMISETA SILK LOWKEY BORDO FIGO G', 39.805),
    ], TIPOS, 120, 'centavo_90')

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(3)
    expect(linhas[0].tamanho).toBe('G')
    expect(linhas[0].precoSugerido).toBe(87.9)
  })

  it('separa por tamanho', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO M', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS, 120, 'centavo_90')

    expect(linhas).toHaveLength(2)
  })

  it('separa por preço quando o custo difere', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK FLAT AZUL NAVY G', 42.655),
    ], TIPOS, 120, 'centavo_90')

    expect(linhas).toHaveLength(2)
    expect(linhas.map((l) => l.precoSugerido).sort()).toEqual([87.9, 93.9])
  })

  it('guarda as descrições originais que formaram a linha', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS, 120, 'centavo_90')

    expect(linhas[0].origens).toEqual([
      'CAMISETA SILK LOWKEY PRETO G',
      'CAMISETA SILK LOWKEY BRANCO G',
    ])
  })

  it('agrupa pendências de tamanho separadamente do resto', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SORTIDA', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS, 120, 'centavo_90')

    expect(linhas).toHaveLength(2)
    expect(linhas.find((l) => l.tamanho === null)).toBeDefined()
  })

  it('respeita a quantidade da nota, não conta linhas', () => {
    const linhas = agruparLinhas([
      { ...item('CAMISETA BASICA P', 20), quantidade: 12 },
    ], TIPOS, 120, 'centavo_90')

    expect(linhas[0].quantidade).toBe(12)
  })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `npm test -- agrupar`
Expected: FAIL, cannot resolve `@/lib/nf/agrupar`.

- [ ] **Step 3: Implement**

```typescript
// src/lib/nf/agrupar.ts
import { calcularPrecoVenda, type Arredondamento } from '@/lib/preco'
import { interpretarDescricao, type TipoComAliases } from './interpretar'
import type { ItemNota } from './parser-danfe'

export type LinhaConferencia = {
  chave: string
  tipoId: string | null
  termoTipo: string
  tamanho: string | null
  quantidade: number
  custoUnitario: number
  precoSugerido: number
  origens: string[]
}

export function agruparLinhas(
  itens: ItemNota[],
  tipos: TipoComAliases[],
  margem: number,
  arredondamento: Arredondamento,
): LinhaConferencia[] {
  const mapa = new Map<string, LinhaConferencia>()

  for (const item of itens) {
    const { tipoId, termoTipo, tamanho } = interpretarDescricao(item.descricao, tipos)
    const precoSugerido = calcularPrecoVenda(item.valorUnitario, margem, arredondamento)

    // The stock key is brand + type + size + price. Brand is the same for the
    // whole invoice, so it is not part of the key here.
    const chave = `${tipoId ?? termoTipo}|${tamanho ?? ''}|${precoSugerido}`
    const existente = mapa.get(chave)

    if (existente) {
      existente.quantidade += item.quantidade
      existente.origens.push(item.descricao)
      continue
    }

    mapa.set(chave, {
      chave,
      tipoId,
      termoTipo,
      tamanho,
      quantidade: item.quantidade,
      custoUnitario: item.valorUnitario,
      precoSugerido,
      origens: [item.descricao],
    })
  }

  return [...mapa.values()]
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm test -- agrupar`
Expected: PASS, 6 tests.

- [ ] **Step 5: Verify against the real invoice page**

Add a temporary test that feeds `parsearItensDanfe(fixture)` into `agruparLinhas` with margin 120 and `centavo_90`.
Expected exactly six lines:

| Tipo | Tamanho | Qtd | Preço |
|---|---|---|---|
| Camiseta | M | 1 | 87,90 |
| Camiseta | G | 3 | 87,90 |
| Camiseta | P | 1 | 93,90 |
| Camiseta | M | 2 | 93,90 |
| Camiseta | G | 1 | 93,90 |
| Camiseta | P | 1 | 106,90 |

Nine invoice lines became six stock lines. Keep this as a permanent test — it is the closest thing to an end-to-end proof the deterministic path has.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/agrupar.ts tests/unit/nf/agrupar.test.ts
git commit -m "feat: group invoice items into priced stock lines"
```

---

### Task 6: PDF text extraction

**Files:**
- Create: `src/lib/nf/extrair-texto.ts`

**Interfaces:**
- Produces: `extrairTextoPdf(buffer: Uint8Array): Promise<string>`

- [ ] **Step 1: Install unpdf**

```bash
npm install unpdf
```

- [ ] **Step 2: Implement**

```typescript
// src/lib/nf/extrair-texto.ts
import { extractText } from 'unpdf'

/**
 * Extracts text from a PDF buffer.
 *
 * mergePages: false keeps one string per page, and pages are joined with a
 * newline so an item block never straddles the seam without a break — the
 * parser relies on line boundaries.
 */
export async function extrairTextoPdf(buffer: Uint8Array): Promise<string> {
  const { text } = await extractText(buffer, { mergePages: false })
  return (Array.isArray(text) ? text : [text]).join('\n')
}
```

- [ ] **Step 3: Verify with the real invoice**

Write a throwaway script in the scratchpad that reads the owner's PDF, calls `extrairTextoPdf`, and prints the first 300 characters.
Expected: readable DANFE text with `RECEBEMOS DE SAND BEACH` present. If the output is empty, the PDF is image-only and only the Gemini path can read it — record that and continue.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/extrair-texto.ts package.json
git commit -m "feat: PDF text extraction with unpdf"
```

---

### Task 7: Gemini fallback

**Files:**
- Create: `src/lib/nf/gemini.ts`
- Modify: `.env.example` (add `GEMINI_API_KEY`)

**Interfaces:**
- Consumes: `ItemNota` (Task 2), `CabecalhoNota` (Task 3)
- Produces: `extrairComGemini(pdf: Uint8Array): Promise<{cabecalho: CabecalhoNota, itens: ItemNota[]}>`

- [ ] **Step 1: Install the SDK and register the key**

```bash
npm install @google/genai
```
Create the key at Google AI Studio, add `GEMINI_API_KEY=` to `.env.example`, the real value to `.env.local`, and the same variable in Netlify → Environment variables. **Never** name it `NEXT_PUBLIC_*`.

- [ ] **Step 2: Implement**

```typescript
// src/lib/nf/gemini.ts
import { GoogleGenAI } from '@google/genai'
import type { ItemNota } from './parser-danfe'
import type { CabecalhoNota } from './cabecalho'

const ESQUEMA = {
  type: 'object',
  properties: {
    chaveAcesso: { type: 'string', description: 'Chave de acesso da NF-e, 44 dígitos, sem espaços' },
    emitente: { type: 'string', description: 'Razão social do emitente' },
    cnpj: { type: 'string', description: 'CNPJ do emitente, só dígitos' },
    marcaSugerida: { type: 'string', description: 'Marca das roupas, deduzida do emitente ou do e-mail' },
    valorTotal: { type: 'number', description: 'Valor total da nota' },
    itens: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          descricao: { type: 'string', description: 'Descrição do produto exatamente como na nota' },
          quantidade: { type: 'number' },
          valorUnitario: { type: 'number', description: 'Valor unitário, ponto como separador decimal' },
          valorTotal: { type: 'number' },
          codigoProduto: { type: 'string' },
          ncm: { type: 'string' },
        },
        required: ['descricao', 'quantidade', 'valorUnitario', 'valorTotal'],
      },
    },
  },
  required: ['itens'],
}

const INSTRUCAO = `Você recebe o PDF de uma DANFE (nota fiscal eletrônica brasileira) de um
fornecedor de roupas. Extraia o cabeçalho e TODAS as linhas da tabela "DADOS DO PRODUTO/SERVIÇO".

Regras:
- Uma linha da tabela = um item. Não agrupe, não resuma, não omita nenhuma linha.
- "descricao" deve ser o texto do produto exatamente como impresso, unindo quebras de linha
  com um espaço. Não inclua código de pedido/referência (padrões como "XXXX-0000").
- Valores usam vírgula decimal na nota; devolva números com ponto decimal.
- "marcaSugerida" sai do domínio do e-mail do emitente ou da razão social. Se não der para
  deduzir, deixe vazio. Nunca invente.
- Se um campo não existir na nota, omita-o em vez de preencher com um palpite.`

export async function extrairComGemini(
  pdf: Uint8Array,
): Promise<{ cabecalho: CabecalhoNota; itens: ItemNota[] }> {
  const chave = process.env.GEMINI_API_KEY
  if (!chave) throw new Error('GEMINI_API_KEY não configurada.')

  const ai = new GoogleGenAI({ apiKey: chave })

  const resposta = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType: 'application/pdf', data: Buffer.from(pdf).toString('base64') } },
        { text: INSTRUCAO },
      ],
    }],
    config: { responseMimeType: 'application/json', responseSchema: ESQUEMA },
  })

  const bruto = JSON.parse(resposta.text ?? '{}')

  return {
    cabecalho: {
      chaveAcesso: bruto.chaveAcesso?.replace(/\D/g, '') || null,
      emitente: bruto.emitente || null,
      cnpj: bruto.cnpj?.replace(/\D/g, '') || null,
      marcaSugerida: bruto.marcaSugerida || null,
      valorTotal: typeof bruto.valorTotal === 'number' ? bruto.valorTotal : null,
    },
    itens: (bruto.itens ?? []).map((i: Record<string, unknown>) => ({
      descricao: String(i.descricao ?? ''),
      quantidade: Number(i.quantidade ?? 0),
      valorUnitario: Number(i.valorUnitario ?? 0),
      valorTotal: Number(i.valorTotal ?? 0),
      codigoProduto: i.codigoProduto ? String(i.codigoProduto) : null,
      ncm: i.ncm ? String(i.ncm) : null,
    })).filter((i: ItemNota) => i.descricao && i.quantidade > 0),
  }
}
```

The schema is what makes this safe to consume: whatever the layout, the shape coming back is the same one the deterministic parser produces, so everything downstream is layout-agnostic.

- [ ] **Step 3: Verify the fallback works on a real PDF**

Temporarily force the fallback (comment out the deterministic call in Task 8's orchestrator) and run one import with the Maresia PDF.
Expected: items come back with the same descriptions the parser found. Compare the count against 70. Restore the deterministic call afterwards.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/gemini.ts .env.example package.json
git commit -m "feat: Gemini fallback extraction with fixed schema"
```

---

### Task 8: Orchestrator and analysis action

**Files:**
- Create: `src/lib/nf/index.ts`
- Create: `src/actions/nota.ts`

**Interfaces:**
- Consumes: everything from Tasks 2–7, `lerConfiguracoes` (core Task 13), `listarMarcas`/`sugerirParecido` (core Task 12)
- Produces:
  - `type AnaliseNota = {cabecalho: CabecalhoNota, linhas: LinhaConferencia[], viaIa: boolean, jaImportada: boolean, marcaId: string | null, marcaNome: string | null}`
  - `analisarNotas(formData: FormData): Promise<{analises?: AnaliseNota[], erro?: string}>` — one analysis per attached PDF

- [ ] **Step 1: Write the orchestrator**

```typescript
// src/lib/nf/index.ts
import { extrairTextoPdf } from './extrair-texto'
import { parsearItensDanfe, type ItemNota } from './parser-danfe'
import { parsearCabecalho, type CabecalhoNota } from './cabecalho'
import { extrairComGemini } from './gemini'

export type ExtracaoNota = {
  cabecalho: CabecalhoNota
  itens: ItemNota[]
  viaIa: boolean
}

/**
 * Deterministic first, AI second.
 *
 * The parser handles the store's main supplier for free and instantly. Gemini
 * only runs when the parser recognises nothing — an unknown issuer layout, or
 * a scanned PDF with no text layer.
 */
export async function extrairNota(pdf: Uint8Array): Promise<ExtracaoNota> {
  const texto = await extrairTextoPdf(pdf)
  const itens = parsearItensDanfe(texto)

  if (itens.length > 0) {
    return { cabecalho: parsearCabecalho(texto), itens, viaIa: false }
  }

  const viaIa = await extrairComGemini(pdf)
  return { ...viaIa, viaIa: true }
}
```

- [ ] **Step 2: Write the analysis action**

```typescript
// src/actions/nota.ts
'use server'

import { criarClienteServidor } from '@/lib/supabase/server'
import { extrairNota } from '@/lib/nf'
import { agruparLinhas, type LinhaConferencia } from '@/lib/nf/agrupar'
import type { TipoComAliases } from '@/lib/nf/interpretar'
import type { CabecalhoNota } from '@/lib/nf/cabecalho'
import { lerConfiguracoes } from '@/actions/estoque'
import { sugerirParecido } from '@/lib/texto'

export type AnaliseNota = {
  cabecalho: CabecalhoNota
  linhas: LinhaConferencia[]
  viaIa: boolean
  jaImportada: boolean
  marcaId: string | null
  marcaNome: string | null
}

const TAMANHO_MAXIMO = 10 * 1024 * 1024 // 10 MB
const MAXIMO_ARQUIVOS = 10

/**
 * A purchase usually arrives as two or three invoices, so the upload takes
 * several files and returns one analysis per file. They are reviewed and
 * confirmed one at a time: each invoice has its own access key and its own
 * duplicate check, and merging them into a single review would lose that.
 */
export async function analisarNotas(
  formData: FormData,
): Promise<{ analises?: AnaliseNota[]; erro?: string }> {
  const arquivos = formData.getAll('arquivos').filter((a): a is File => a instanceof File)

  if (arquivos.length === 0) return { erro: 'Anexe o PDF da nota.' }
  if (arquivos.length > MAXIMO_ARQUIVOS) return { erro: `No máximo ${MAXIMO_ARQUIVOS} arquivos por vez.` }

  for (const arquivo of arquivos) {
    if (arquivo.type !== 'application/pdf') return { erro: `"${arquivo.name}" não é um PDF.` }
    if (arquivo.size > TAMANHO_MAXIMO) return { erro: `"${arquivo.name}" passa de 10 MB.` }
  }

  const analises: AnaliseNota[] = []

  for (const arquivo of arquivos) {
    const r = await analisarUm(new Uint8Array(await arquivo.arrayBuffer()))
    if (r.erro) return { erro: `${arquivo.name}: ${r.erro}` }
    if (r.analise) analises.push(r.analise)
  }

  return { analises }
}

async function analisarUm(
  pdf: Uint8Array,
): Promise<{ analise?: AnaliseNota; erro?: string }> {
  const supabase = await criarClienteServidor()

  let extracao
  try {
    extracao = await extrairNota(pdf)
  } catch {
    return { erro: 'Não foi possível ler o PDF. Lance a mercadoria manualmente.' }
  }

  if (extracao.itens.length === 0) {
    return { erro: 'Nenhum item encontrado nesta nota. Lance a mercadoria manualmente.' }
  }

  // Duplicate guard: one movement carrying this key is enough to prove the
  // invoice was already imported.
  let jaImportada = false
  if (extracao.cabecalho.chaveAcesso) {
    const { count } = await supabase
      .from('movimentos_estoque')
      .select('*', { count: 'exact', head: true })
      .eq('nf_chave', extracao.cabecalho.chaveAcesso)
    jaImportada = (count ?? 0) > 0
  }

  const [{ data: tiposBrutos }, { data: marcas }, config] = await Promise.all([
    supabase.from('tipos_peca').select('id, nome, aliases'),
    supabase.from('marcas').select('id, nome, cnpj_emitente'),
    lerConfiguracoes(),
  ])

  const tipos = (tiposBrutos ?? []) as TipoComAliases[]

  // Brand resolution, cheapest signal first: a CNPJ already seen resolves
  // silently; otherwise the e-mail domain hint is matched against known brands.
  const porCnpj = extracao.cabecalho.cnpj
    ? (marcas ?? []).find((m) => m.cnpj_emitente === extracao.cabecalho.cnpj)
    : undefined

  const porNome = !porCnpj && extracao.cabecalho.marcaSugerida
    ? sugerirParecido(extracao.cabecalho.marcaSugerida, marcas ?? [], (m) => m.nome)
      ?? (marcas ?? []).find(
        (m) => m.nome.toUpperCase() === extracao.cabecalho.marcaSugerida!.toUpperCase(),
      )
    : undefined

  const marca = porCnpj ?? porNome ?? null

  return {
    analise: {
      cabecalho: extracao.cabecalho,
      viaIa: extracao.viaIa,
      jaImportada,
      marcaId: marca?.id ?? null,
      marcaNome: marca?.nome ?? extracao.cabecalho.marcaSugerida ?? null,
      linhas: agruparLinhas(extracao.itens, tipos, config.margemPadrao, config.arredondamento),
    },
  }
}
```

- [ ] **Step 3: Verify with the real PDF**

Temporarily call `analisarNotas` from a test page with the owner's invoice.
Expected: one analysis, with `viaIa: false`, `marcaNome: 'Maresia'`, `jaImportada: false`, and a `linhas` array whose quantities sum to 71. Then attach the same PDF twice.
Expected: two analyses, each complete — the second is *not* flagged as duplicate, because neither has been imported yet. The guard fires on confirmation, not on reading.

- [ ] **Step 4: Commit point** *(owner triggers)*

```bash
git add src/lib/nf/index.ts src/actions/nota.ts
git commit -m "feat: invoice analysis orchestrator"
```

---

### Task 9: Transactional import RPC

**Files:**
- Create: `supabase/migrations/<timestamp>_rpc_nota.sql`
- Test: `tests/integracao/nota.test.ts`

**Interfaces:**
- Produces SQL function:
  - `public.importar_nota(p_marca_id uuid, p_linhas jsonb, p_nf_chave text) returns integer` — returns how many stock lines were touched
  - Each element of `p_linhas`: `{"tipo_id": uuid, "tamanho": text|null, "quantidade": int, "preco": numeric, "custo": numeric, "origem": text}`

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new rpc_nota
```

- [ ] **Step 2: Write the function**

```sql
-- Imports a whole invoice in one transaction. Either every line lands or none
-- does: a half-imported invoice is impossible to reconcile afterwards, because
-- re-importing would double whatever did land.
create or replace function public.importar_nota(
  p_marca_id  uuid,
  p_linhas    jsonb,
  p_nf_chave  text
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario   uuid := auth.uid();
  v_linha     jsonb;
  v_tipo_id   uuid;
  v_tamanho   text;
  v_qtd       integer;
  v_preco     numeric(10,2);
  v_custo     numeric(10,3);
  v_origem    text;
  v_item_id   uuid;
  v_saldo     integer;
  v_total     integer := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_linhas) = 0 then raise exception 'nota sem linhas'; end if;

  if p_nf_chave is not null and exists (
    select 1 from movimentos_estoque where nf_chave = p_nf_chave
  ) then
    raise exception 'nota ja importada: %', p_nf_chave;
  end if;

  for v_linha in select * from jsonb_array_elements(p_linhas) loop
    v_tipo_id := (v_linha->>'tipo_id')::uuid;
    v_tamanho := nullif(v_linha->>'tamanho', '');
    v_qtd     := (v_linha->>'quantidade')::integer;
    v_preco   := (v_linha->>'preco')::numeric;
    v_custo   := nullif(v_linha->>'custo', '')::numeric;
    v_origem  := v_linha->>'origem';

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_preco <= 0 then raise exception 'preco invalido: %', v_preco; end if;

    -- Find-or-create the stock line. `is not distinct from` is what makes a
    -- NULL size match a NULL size; plain `=` never would.
    select id into v_item_id
      from itens_estoque
     where marca_id = p_marca_id
       and tipo_id = v_tipo_id
       and tamanho is not distinct from v_tamanho
       and preco_venda = v_preco;

    if v_item_id is null then
      insert into itens_estoque (marca_id, tipo_id, tamanho, pendente_tamanho, preco_venda)
      values (p_marca_id, v_tipo_id, v_tamanho, v_tamanho is null, v_preco)
      returning id into v_item_id;
    end if;

    update itens_estoque
       set saldo = saldo + v_qtd,
           custo_medio = case
             when v_custo is null then custo_medio
             when custo_medio is null or saldo = 0 then v_custo
             else round(((custo_medio * saldo) + (v_custo * v_qtd)) / (saldo + v_qtd), 3)
           end,
           atualizado_em = now()
     where id = v_item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave)
    values
      (v_item_id, 'entrada_nf', v_qtd, v_saldo, v_usuario, v_origem, p_nf_chave);

    v_total := v_total + 1;
  end loop;

  return v_total;
end $$;
```

- [ ] **Step 3: Push**

```bash
npx supabase db push --linked
```

- [ ] **Step 4: Write the failing integration tests**

```typescript
// tests/integracao/nota.test.ts
import { describe, it, expect, beforeAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clienteAutenticado } from './setup'

async function marcaETipo(supabase: SupabaseClient, sufixo: string) {
  const { data: marca } = await supabase
    .from('marcas').insert({ nome: `NotaMarca${sufixo}` }).select('id').single()
  const { data: tipo } = await supabase
    .from('tipos_peca').insert({ nome: `NotaTipo${sufixo}` }).select('id').single()
  return { marcaId: marca!.id, tipoId: tipo!.id }
}

describe('importar_nota', () => {
  let supabase: SupabaseClient

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  it('cria as linhas de estoque e os movimentos', async () => {
    const sufixo = String(Date.now())
    const { marcaId, tipoId } = await marcaETipo(supabase, sufixo)
    const chave = `9${sufixo}`.padEnd(44, '0')

    const { data: total, error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chave,
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'G', quantidade: 3, preco: 89.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO G' },
        { tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 89.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO M' },
      ],
    })

    expect(error).toBeNull()
    expect(total).toBe(2)

    const { data: itens } = await supabase
      .from('itens_estoque').select('tamanho, saldo, custo_medio').eq('marca_id', marcaId)

    expect(itens).toHaveLength(2)
    expect(itens!.find((i) => i.tamanho === 'G')!.saldo).toBe(3)
    expect(Number(itens!.find((i) => i.tamanho === 'G')!.custo_medio)).toBe(39.805)
  })

  it('recusa importar a mesma nota duas vezes', async () => {
    const sufixo = String(Date.now() + 1)
    const { marcaId, tipoId } = await marcaETipo(supabase, sufixo)
    const chave = `8${sufixo}`.padEnd(44, '0')
    const linhas = [
      { tipo_id: tipoId, tamanho: 'P', quantidade: 2, preco: 50, custo: 20, origem: 'X' },
    ]

    await supabase.rpc('importar_nota', { p_marca_id: marcaId, p_nf_chave: chave, p_linhas: linhas })
    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chave, p_linhas: linhas,
    })

    expect(error).not.toBeNull()

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('marca_id', marcaId).single()
    expect(item!.saldo).toBe(2) // not 4
  })

  it('soma ao saldo de uma linha que já existe', async () => {
    const sufixo = String(Date.now() + 2)
    const { marcaId, tipoId } = await marcaETipo(supabase, sufixo)
    const linha = { tipo_id: tipoId, tamanho: 'G', quantidade: 2, preco: 89.9, custo: 40, origem: 'X' }

    await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: `7${sufixo}`.padEnd(44, '0'), p_linhas: [linha],
    })
    await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: `6${sufixo}`.padEnd(44, '0'), p_linhas: [linha],
    })

    const { data: itens } = await supabase
      .from('itens_estoque').select('saldo').eq('marca_id', marcaId)

    expect(itens).toHaveLength(1)
    expect(itens![0].saldo).toBe(4)
  })

  it('cria uma única linha pendente para tamanhos nulos repetidos', async () => {
    const sufixo = String(Date.now() + 3)
    const { marcaId, tipoId } = await marcaETipo(supabase, sufixo)

    await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `5${sufixo}`.padEnd(44, '0'),
      p_linhas: [
        { tipo_id: tipoId, tamanho: null, quantidade: 6, preco: 70, custo: 30, origem: 'SORTIDA' },
      ],
    })
    await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `4${sufixo}`.padEnd(44, '0'),
      p_linhas: [
        { tipo_id: tipoId, tamanho: null, quantidade: 6, preco: 70, custo: 30, origem: 'SORTIDA' },
      ],
    })

    const { data: itens } = await supabase
      .from('itens_estoque').select('saldo, pendente_tamanho').eq('marca_id', marcaId)

    expect(itens).toHaveLength(1)
    expect(itens![0].saldo).toBe(12)
    expect(itens![0].pendente_tamanho).toBe(true)
  })

  it('não deixa nada gravado quando uma linha é inválida', async () => {
    const sufixo = String(Date.now() + 4)
    const { marcaId, tipoId } = await marcaETipo(supabase, sufixo)

    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: `3${sufixo}`.padEnd(44, '0'),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'P', quantidade: 2, preco: 50, custo: 20, origem: 'boa' },
        { tipo_id: tipoId, tamanho: 'M', quantidade: 0, preco: 50, custo: 20, origem: 'ruim' },
      ],
    })

    expect(error).not.toBeNull()

    const { count } = await supabase
      .from('itens_estoque').select('*', { count: 'exact', head: true }).eq('marca_id', marcaId)
    expect(count).toBe(0)
  })
})
```

The last test is the one worth the whole task: a bad line in the middle of an invoice must leave the database exactly as it was, because a partial import cannot be re-run without doubling what already landed.

- [ ] **Step 5: Run**

Run: `npm run test:db -- nota`
Expected: PASS, 5 tests.

- [ ] **Step 6: Commit point** *(owner triggers)*

```bash
git add supabase tests/integracao/nota.test.ts
git commit -m "feat: transactional invoice import with duplicate guard"
```

---

### Task 10: Upload and review screen

**Files:**
- Create: `src/app/(app)/nota/page.tsx`, `src/app/(app)/nota/Conferencia.tsx`
- Modify: `src/actions/nota.ts` (add `importarNota`, `aprenderAlias`)
- Modify: `src/app/(app)/layout.tsx` (add the "Nota" nav item)

**Interfaces:**
- Consumes: `analisarNota` (Task 8), `importar_nota` RPC (Task 9), `criarMarca` (core Task 12)
- Produces:
  - `importarNota(marcaId: string, linhas: LinhaFinal[], nfChave: string | null): Promise<{erro?: string, total?: number}>` where `LinhaFinal = {tipoId: string, tamanho: string | null, quantidade: number, preco: number, custo: number | null, origem: string}`
  - `aprenderAlias(tipoId: string, alias: string): Promise<{erro?: string}>`

- [ ] **Step 1: Add the import and alias actions**

```typescript
// append to src/actions/nota.ts
import { revalidatePath } from 'next/cache'
import { normalizar } from '@/lib/texto'

export type LinhaFinal = {
  tipoId: string
  tamanho: string | null
  quantidade: number
  preco: number
  custo: number | null
  origem: string
}

export async function importarNota(
  marcaId: string,
  linhas: LinhaFinal[],
  nfChave: string | null,
): Promise<{ erro?: string; total?: number }> {
  if (!marcaId) return { erro: 'Escolha a marca antes de confirmar.' }
  if (linhas.length === 0) return { erro: 'Nenhuma linha para importar.' }
  if (linhas.some((l) => !l.tipoId)) return { erro: 'Há linhas sem tipo de peça definido.' }

  const supabase = await criarClienteServidor()

  const { data, error } = await supabase.rpc('importar_nota', {
    p_marca_id: marcaId,
    p_nf_chave: nfChave,
    p_linhas: linhas.map((l) => ({
      tipo_id: l.tipoId,
      tamanho: l.tamanho,
      quantidade: l.quantidade,
      preco: l.preco,
      custo: l.custo,
      origem: l.origem,
    })),
  })

  if (error) {
    return { erro: error.message.includes('ja importada')
      ? 'Esta nota já foi importada antes.'
      : 'Não foi possível importar a nota.' }
  }

  revalidatePath('/estoque')
  revalidatePath('/')
  return { total: data as number }
}

/**
 * Teaches the dictionary a new spelling. Called once per novel term, on the
 * user's confirmation — the AI proposes, it never decides, because a wrong
 * merge cannot be undone from the ledger alone.
 */
export async function aprenderAlias(tipoId: string, alias: string): Promise<{ erro?: string }> {
  const termo = normalizar(alias)
  if (!termo) return { erro: 'Termo vazio.' }

  const supabase = await criarClienteServidor()

  const { data: tipo } = await supabase
    .from('tipos_peca').select('aliases').eq('id', tipoId).single()
  if (!tipo) return { erro: 'Tipo de peça não encontrado.' }

  if (tipo.aliases.includes(termo)) return {}

  const { error } = await supabase
    .from('tipos_peca').update({ aliases: [...tipo.aliases, termo] }).eq('id', tipoId)

  return error ? { erro: 'Não foi possível salvar o apelido.' } : {}
}
```

- [ ] **Step 2: Write the upload page**

```tsx
// src/app/(app)/nota/page.tsx
import { listarMarcas, listarTipos } from '@/actions/catalogo'
import { Conferencia } from './Conferencia'

export default async function NotaPage() {
  const [marcas, tipos] = await Promise.all([listarMarcas(), listarTipos()])
  return <Conferencia marcas={marcas} tipos={tipos} />
}
```

- [ ] **Step 3: Write the review screen**

```tsx
// src/app/(app)/nota/Conferencia.tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { analisarNotas, importarNota, aprenderAlias, type AnaliseNota } from '@/actions/nota'
import { criarMarca, type Marca, type TipoPeca } from '@/actions/catalogo'

type LinhaEditavel = {
  chave: string
  tipoId: string | null
  termoTipo: string
  tipoEraDesconhecido: boolean
  tamanho: string | null
  quantidade: number
  preco: number
  custo: number
  origens: string[]
}

export function Conferencia({ marcas, tipos }: { marcas: Marca[]; tipos: TipoPeca[] }) {
  const router = useRouter()
  const [fila, setFila] = useState<AnaliseNota[]>([])
  const [indice, setIndice] = useState(0)
  const [linhas, setLinhas] = useState<LinhaEditavel[]>([])
  const [marcaId, setMarcaId] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  const analise = fila[indice] ?? null

  async function carregarNaTela(a: AnaliseNota) {
    setMarcaId(a.marcaId)
    setLinhas(a.linhas.map((l) => ({
      chave: l.chave,
      tipoId: l.tipoId,
      termoTipo: l.termoTipo,
      // Recorded before the user touches anything: it is what decides whether
      // the dictionary learns a new spelling on confirmation.
      tipoEraDesconhecido: l.tipoId === null,
      tamanho: l.tamanho,
      quantidade: l.quantidade,
      preco: l.precoSugerido,
      custo: l.custoUnitario,
      origens: l.origens,
    })))

    // A brand the invoice names but the store has never registered: create it
    // now so the CNPJ gets attached and the next invoice resolves silently.
    if (!a.marcaId && a.marcaNome) {
      const nova = await criarMarca(a.marcaNome, true)
      if (nova.marca) setMarcaId(nova.marca.id)
    }
  }

  async function enviar(formData: FormData) {
    setCarregando(true)
    setErro('')

    const r = await analisarNotas(formData)
    setCarregando(false)

    if (r.erro || !r.analises?.length) return setErro(r.erro ?? 'Falha ao ler a nota.')

    setFila(r.analises)
    setIndice(0)
    await carregarNaTela(r.analises[0])
  }

  function atualizar(chave: string, campo: keyof LinhaEditavel, valor: unknown) {
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, [campo]: valor } : l)))
  }

  async function confirmar() {
    if (!marcaId) return setErro('Escolha a marca.')
    setCarregando(true)
    setErro('')

    // Terms the dictionary did not know are taught here, after the user picked
    // the type on screen — one confirmation per term, for good. Only lines that
    // arrived unresolved teach anything; a line the dictionary already matched
    // has nothing new to say.
    await Promise.all(
      linhas
        .filter((l) => l.tipoEraDesconhecido && l.tipoId && l.termoTipo)
        .map((l) => aprenderAlias(l.tipoId!, l.termoTipo)),
    )

    const r = await importarNota(
      marcaId,
      linhas.map((l) => ({
        tipoId: l.tipoId!,
        tamanho: l.tamanho,
        quantidade: l.quantidade,
        preco: l.preco,
        custo: l.custo,
        origem: l.origens.join(' | '),
      })),
      analise?.cabecalho.chaveAcesso ?? null,
    )

    setCarregando(false)
    if (r.erro) return setErro(r.erro)

    // More invoices in this batch? Move to the next instead of leaving the
    // screen — the operator attached them together and expects to finish them
    // together.
    const proximo = indice + 1
    if (proximo < fila.length) {
      setIndice(proximo)
      await carregarNaTela(fila[proximo])
      return
    }

    setFila([])
    setLinhas([])
    router.push('/estoque')
  }

  if (!analise) {
    return (
      <form action={enviar} className="space-y-4">
        <h1 className="text-xl font-semibold">Entrada por nota fiscal</h1>
        <p className="text-sm text-neutral-500">
          Pode anexar mais de um PDF — você confere uma nota de cada vez.
        </p>
        <input type="file" name="arquivos" accept="application/pdf" multiple required
          className="w-full rounded-lg border p-4" />
        <button type="submit" disabled={carregando}
          className="w-full rounded-lg bg-black p-4 text-lg text-white disabled:opacity-50">
          {carregando ? 'Lendo as notas…' : 'Ler notas'}
        </button>
        {erro && <p className="text-red-600">{erro}</p>}
      </form>
    )
  }

  const totalPecas = linhas.reduce((s, l) => s + l.quantidade, 0)
  const totalCusto = linhas.reduce((s, l) => s + l.custo * l.quantidade, 0)
  const divergencia = analise.cabecalho.valorTotal
    ? Math.abs(totalCusto - analise.cabecalho.valorTotal)
    : 0

  return (
    <div className="space-y-5">
      {fila.length > 1 && (
        <p className="text-sm text-neutral-500">Nota {indice + 1} de {fila.length}</p>
      )}

      {analise.jaImportada && (
        <p className="rounded-lg border border-red-400 bg-red-50 p-3">
          ⚠ Esta nota já foi importada antes. Confirmar de novo vai duplicar o estoque.
        </p>
      )}

      {analise.viaIa && (
        <p className="rounded-lg border border-blue-300 bg-blue-50 p-3 text-sm">
          Layout desconhecido — a leitura foi feita por IA. Confira com atenção.
        </p>
      )}

      <section>
        <h2 className="font-semibold">Marca</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {marcas.map((m) => (
            <button key={m.id} onClick={() => setMarcaId(m.id)}
              className={`rounded-full border px-4 py-2 ${marcaId === m.id ? 'bg-black text-white' : ''}`}>
              {m.nome}
            </button>
          ))}
        </div>
      </section>

      <ul className="divide-y">
        {linhas.map((l) => (
          <li key={l.chave} className="space-y-2 py-3">
            <p className="text-xs text-neutral-500">{l.origens.join(' · ')}</p>

            <div className="flex flex-wrap items-center gap-2">
              <select value={l.tipoId ?? ''} onChange={(e) => atualizar(l.chave, 'tipoId', e.target.value)}
                className={`rounded-lg border p-2 ${l.tipoId ? '' : 'border-amber-500 bg-amber-50'}`}>
                <option value="">tipo?</option>
                {tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
              </select>

              <input value={l.tamanho ?? ''} placeholder="tam."
                onChange={(e) => atualizar(l.chave, 'tamanho', e.target.value.toUpperCase() || null)}
                className={`w-20 rounded-lg border p-2 text-center ${l.tamanho ? '' : 'border-amber-500 bg-amber-50'}`} />

              <input value={l.quantidade} inputMode="numeric"
                onChange={(e) => atualizar(l.chave, 'quantidade', Number(e.target.value) || 0)}
                className="w-16 rounded-lg border p-2 text-center" />

              <input value={l.preco} inputMode="decimal"
                onChange={(e) => atualizar(l.chave, 'preco', Number(e.target.value.replace(',', '.')) || 0)}
                className="w-24 rounded-lg border p-2 text-center" />
            </div>

            {!l.tipoId && (
              <p className="text-sm text-amber-700">
                Termo novo: <strong>{l.termoTipo}</strong>. Escolha o tipo — o sistema aprende e não pergunta de novo.
              </p>
            )}
          </li>
        ))}
      </ul>

      <section className="space-y-2 border-t pt-3">
        <p>{linhas.length} linhas · {totalPecas} peças</p>
        <p className="text-sm text-neutral-500">
          Custo somado: R$ {totalCusto.toFixed(2)}
          {analise.cabecalho.valorTotal !== null && ` · nota: R$ ${analise.cabecalho.valorTotal.toFixed(2)}`}
        </p>
        {divergencia > 0.5 && (
          <p className="rounded-lg border border-amber-400 bg-amber-50 p-3">
            ⚠ O custo somado não bate com o total da nota (diferença de R$ {divergencia.toFixed(2)}). Confira as quantidades.
          </p>
        )}

        <button onClick={confirmar} disabled={carregando || linhas.some((l) => !l.tipoId)}
          className="w-full rounded-lg bg-black p-4 text-lg text-white disabled:opacity-50">
          {carregando ? 'Importando…' : 'Confirmar e lançar no estoque'}
        </button>
        {erro && <p className="text-red-600">{erro}</p>}
      </section>
    </div>
  )
}
```

The arithmetic check against the invoice total is deliberate: it catches a dropped or duplicated line without anyone re-reading the paper, and it works identically whether the parser or the AI produced the numbers.

- [ ] **Step 4: Add the nav item**

In `src/app/(app)/layout.tsx`, change the nav to four columns and add:
```tsx
<Link href="/nota" className="p-4">Nota</Link>
```
adjusting `grid-cols-3` to `grid-cols-4`.

- [ ] **Step 5: Verify the full import with the real invoice**

Run `npm run dev`, go to Nota, attach `23260701755087000170550010003920281007913218.pdf`.
Expected: brand resolves to Maresia, no AI banner (deterministic path), the lines sum to 71 pieces, and the cost total matches R$ 4.070,05 within a few cents. Confirm and check Estoque.

- [ ] **Step 5b: Verify the multi-file queue**

Attach two PDFs at once (the same invoice twice is fine for this check).
Expected: "Nota 1 de 2" appears, confirming the first advances to the second instead of leaving the screen, and the second is refused by the duplicate guard — which is exactly the right behaviour for the same file, and would not fire for two genuinely different invoices.

- [ ] **Step 6: Verify the duplicate guard end to end**

Import the same PDF again.
Expected: the red "já foi importada" banner appears, and confirming is refused by the database with "Esta nota já foi importada antes."

- [ ] **Step 7: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/nota" "src/app/(app)/layout.tsx" src/actions/nota.ts
git commit -m "feat: invoice upload and review screen"
```

---

### Task 11: Resolving pending sizes

**Files:**
- Create: `src/app/(app)/estoque/pendentes/page.tsx`, `src/app/(app)/estoque/pendentes/Distribuir.tsx`
- Modify: `src/actions/estoque.ts` (add `distribuirTamanhos`)
- Modify: `src/app/(app)/estoque/page.tsx` (link the warning banner)

**Interfaces:**
- Consumes: `ajustar_saldo` and `dar_entrada` RPCs (core Task 10)
- Produces: `distribuirTamanhos(itemId: string, distribuicao: {tamanho: string, quantidade: number}[]): Promise<{erro?: string}>`

- [ ] **Step 1: Write the action**

```typescript
// append to src/actions/estoque.ts

/**
 * Splits a pending-size line into real sizes.
 *
 * Implemented as an adjustment down on the pending line plus entries on the
 * sized lines, so every piece moved leaves a trace. The pending line is zeroed
 * rather than deleted: its ledger history has to stay attached to something.
 */
export async function distribuirTamanhos(
  itemId: string,
  distribuicao: { tamanho: string; quantidade: number }[],
): Promise<{ erro?: string }> {
  const total = distribuicao.reduce((s, d) => s + d.quantidade, 0)
  if (total <= 0) return { erro: 'Informe ao menos uma peça.' }

  const supabase = await criarClienteServidor()

  const { data: pendente } = await supabase
    .from('itens_estoque')
    .select('id, marca_id, tipo_id, preco_venda, custo_medio, saldo')
    .eq('id', itemId).single()

  if (!pendente) return { erro: 'Item não encontrado.' }
  if (total > pendente.saldo) return { erro: `Só há ${pendente.saldo} peças para distribuir.` }

  for (const d of distribuicao) {
    if (d.quantidade <= 0) continue

    const r = await entradaManual({
      marcaId: pendente.marca_id,
      tipoId: pendente.tipo_id,
      tamanho: d.tamanho,
      preco: Number(pendente.preco_venda),
      quantidade: d.quantidade,
      custo: pendente.custo_medio ? Number(pendente.custo_medio) : undefined,
      tipoMovimento: 'entrada_manual',
    })
    if (r.erro) return { erro: r.erro }
  }

  const { error } = await supabase.rpc('ajustar_saldo', {
    p_item_id: itemId,
    p_novo_saldo: pendente.saldo - total,
    p_motivo: 'distribuição de grade sortida por tamanho',
  })

  if (error) return { erro: 'Não foi possível baixar a linha pendente.' }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}
```

- [ ] **Step 2: Write the screen**

```tsx
// src/app/(app)/estoque/pendentes/page.tsx
import { listarEstoque } from '@/actions/estoque'
import { Distribuir } from './Distribuir'

export default async function PendentesPage() {
  const pendentes = (await listarEstoque({ incluirZerados: false }))
    .filter((l) => l.pendenteTamanho)

  if (pendentes.length === 0) {
    return <p className="text-neutral-500">Nenhum item aguardando tamanho.</p>
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Itens sem tamanho</h1>
      {pendentes.map((l) => <Distribuir key={l.id} linha={l} />)}
    </div>
  )
}
```

```tsx
// src/app/(app)/estoque/pendentes/Distribuir.tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { distribuirTamanhos, type LinhaEstoque } from '@/actions/estoque'
import { TAMANHOS_LETRA } from '@/lib/tamanhos'

export function Distribuir({ linha }: { linha: LinhaEstoque }) {
  const router = useRouter()
  const [quantidades, setQuantidades] = useState<Record<string, string>>({})
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const distribuido = Object.values(quantidades).reduce((s, q) => s + (Number(q) || 0), 0)

  async function confirmar() {
    setSalvando(true)
    setErro('')

    const r = await distribuirTamanhos(
      linha.id,
      Object.entries(quantidades)
        .map(([tamanho, q]) => ({ tamanho, quantidade: Number(q) || 0 }))
        .filter((d) => d.quantidade > 0),
    )

    setSalvando(false)
    if (r.erro) return setErro(r.erro)
    router.refresh()
  }

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <p className="font-semibold">
        {linha.tipo} · {linha.marca} · R$ {linha.preco.toFixed(2)} — {linha.saldo} peças
      </p>

      <div className="grid grid-cols-4 gap-2">
        {TAMANHOS_LETRA.map((t) => (
          <label key={t} className="text-center text-sm">
            {t}
            <input value={quantidades[t] ?? ''} inputMode="numeric"
              onChange={(e) => setQuantidades((q) => ({ ...q, [t]: e.target.value }))}
              className="mt-1 w-full rounded-lg border p-3 text-center" />
          </label>
        ))}
      </div>

      <p className={`text-sm ${distribuido > linha.saldo ? 'text-red-600' : 'text-neutral-500'}`}>
        Distribuídas: {distribuido} de {linha.saldo}
      </p>

      <button onClick={confirmar} disabled={salvando || distribuido === 0 || distribuido > linha.saldo}
        className="w-full rounded-lg bg-black p-4 text-white disabled:opacity-50">
        {salvando ? 'Distribuindo…' : 'Confirmar distribuição'}
      </button>
      {erro && <p className="text-red-600">{erro}</p>}
    </section>
  )
}
```

- [ ] **Step 3: Link the warning banner**

In `src/app/(app)/estoque/page.tsx`, wrap the pending warning in a link:
```tsx
<Link href="/estoque/pendentes" className="block rounded-lg border border-amber-400 bg-amber-50 p-3">
  ⚠ {pendentes.length} {pendentes.length === 1 ? 'item sem tamanho' : 'itens sem tamanho'} definido
</Link>
```

- [ ] **Step 4: Verify**

Import a line with a null size (or create one manually), then distribute 6 pieces as 2 P, 2 M, 2 G.
Expected: three sized lines appear with balance 2 each, the pending line goes to zero, the warning banner disappears, and the ledger holds three `entrada_manual` movements plus one `ajuste` of `-6`.

- [ ] **Step 5: Commit point** *(owner triggers)*

```bash
git add "src/app/(app)/estoque" src/actions/estoque.ts
git commit -m "feat: distribute pending sizes"
```

---

### Task 12: Merging duplicated brands and types

**Files:**
- Modify: `supabase/migrations/<timestamp>_rpc_nota.sql` — or create a new migration
- Create: `src/app/(app)/ajustes/page.tsx`, `src/app/(app)/ajustes/Fundir.tsx`
- Modify: `src/actions/catalogo.ts` (add `fundirMarcas`, `fundirTipos`)

**Interfaces:**
- Produces SQL functions:
  - `public.fundir_marcas(p_origem uuid, p_destino uuid) returns integer`
  - `public.fundir_tipos(p_origem uuid, p_destino uuid) returns integer`

- [ ] **Step 1: Create the migration**

```bash
npx supabase migration new fusoes
```

- [ ] **Step 2: Write the functions**

```sql
-- Merging is the cure for a split that prevention missed. Both functions move
-- stock lines to the survivor, then collapse lines that became identical under
-- the new key: same brand, type, size and price is by definition one line.
create or replace function public.fundir_itens_duplicados()
returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_grupo    record;
  v_manter   uuid;
  v_saldo    integer;
  v_custo    numeric(10,3);
  v_fundidos integer := 0;
begin
  for v_grupo in
    select marca_id, tipo_id, tamanho, preco_venda, array_agg(id order by criado_em) as ids
      from itens_estoque
     group by marca_id, tipo_id, tamanho, preco_venda
    having count(*) > 1
  loop
    v_manter := v_grupo.ids[1];

    select sum(saldo),
           case when sum(saldo) > 0
                then round(sum(coalesce(custo_medio, 0) * saldo) / sum(saldo), 3)
                else max(custo_medio) end
      into v_saldo, v_custo
      from itens_estoque where id = any(v_grupo.ids);

    update movimentos_estoque set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;
    update venda_itens set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;

    delete from itens_estoque where id = any(v_grupo.ids) and id <> v_manter;

    update itens_estoque
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now()
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;


create or replace function public.fundir_marcas(p_origem uuid, p_destino uuid)
returns integer
language plpgsql security invoker set search_path = public as $$
declare v_movidos integer;
begin
  if p_origem = p_destino then raise exception 'origem e destino iguais'; end if;

  update itens_estoque set marca_id = p_destino where marca_id = p_origem;
  get diagnostics v_movidos = row_count;

  perform public.fundir_itens_duplicados();
  delete from marcas where id = p_origem;

  return v_movidos;
end $$;


create or replace function public.fundir_tipos(p_origem uuid, p_destino uuid)
returns integer
language plpgsql security invoker set search_path = public as $$
declare v_movidos integer;
begin
  if p_origem = p_destino then raise exception 'origem e destino iguais'; end if;

  -- The dead type's aliases move too, so an invoice that used its spelling
  -- keeps resolving — to the survivor now.
  update tipos_peca d
     set aliases = (
       select array_agg(distinct a)
         from unnest(d.aliases || o.aliases || array[public.normalizar(o.nome)]) a
     )
    from tipos_peca o
   where d.id = p_destino and o.id = p_origem;

  update itens_estoque set tipo_id = p_destino where tipo_id = p_origem;
  get diagnostics v_movidos = row_count;

  perform public.fundir_itens_duplicados();
  delete from tipos_peca where id = p_origem;

  return v_movidos;
end $$;

-- Same defense in depth as every other RPC in this project.
revoke execute on function public.fundir_itens_duplicados() from public, anon;
revoke execute on function public.fundir_marcas(uuid, uuid) from public, anon;
revoke execute on function public.fundir_tipos(uuid, uuid) from public, anon;
grant  execute on function public.fundir_itens_duplicados() to authenticated, service_role;
grant  execute on function public.fundir_marcas(uuid, uuid) to authenticated, service_role;
grant  execute on function public.fundir_tipos(uuid, uuid) to authenticated, service_role;
```

- [ ] **Step 2b: Make `itens_estoque_chave_uidx` deferrable (required — see note below)**

`fundir_marcas`/`fundir_tipos` reassign `marca_id`/`tipo_id` in bulk *before* calling
`fundir_itens_duplicados()` to collapse the resulting duplicates. With the existing
`itens_estoque_chave_uidx` unique index (checked immediately, not deferred), that
bulk `update` itself fails with `unique_violation` the moment two rows converge on
the same `(marca_id, tipo_id, tamanho, preco_venda)` key — before the collapse step
ever runs. Confirmed by integration test: merging two brands/types that each held
an item with the same type/size/price reproduces `23505` on every run without this
fix. The constraint has to become deferrable so it's only checked at the end of the
transaction, by which point the collapse has already resolved the duplicates.

```sql
drop index if exists public.itens_estoque_chave_uidx;

alter table public.itens_estoque
  add constraint itens_estoque_chave_uidx
  unique nulls not distinct (marca_id, tipo_id, tamanho, preco_venda)
  deferrable initially deferred;
```

Safe to defer: the only other consumer of this index is the `entradaManual`
select-then-insert-catch-23505 path in `src/actions/estoque.ts`, which is a single
standalone insert statement (its own implicit transaction), so deferred vs.
immediate checking behaves identically there. No RPC uses this index as an
`ON CONFLICT` arbiter.

- [ ] **Step 3: Push**

```bash
npx supabase db push --linked
```

- [ ] **Step 4: Add the actions**

```typescript
// append to src/actions/catalogo.ts

export async function fundirMarcas(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha duas marcas diferentes.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('fundir_marcas', { p_origem: origemId, p_destino: destinoId })

  if (error) return { erro: 'Não foi possível fundir as marcas.' }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}

export async function fundirTipos(origemId: string, destinoId: string): Promise<{ erro?: string }> {
  if (origemId === destinoId) return { erro: 'Escolha dois tipos diferentes.' }

  const supabase = await criarClienteServidor()
  const { error } = await supabase.rpc('fundir_tipos', { p_origem: origemId, p_destino: destinoId })

  if (error) return { erro: 'Não foi possível fundir os tipos.' }

  revalidatePath('/estoque')
  revalidatePath('/')
  return {}
}
```

- [ ] **Step 5: Write the screen**

```tsx
// src/app/(app)/ajustes/page.tsx
import { listarMarcas, listarTipos } from '@/actions/catalogo'
import { Fundir } from './Fundir'

export default async function AjustesPage() {
  const [marcas, tipos] = await Promise.all([listarMarcas(), listarTipos()])

  return (
    <div className="space-y-8">
      <Fundir titulo="Fundir marcas duplicadas" itens={marcas} tipo="marca" />
      <Fundir titulo="Fundir tipos duplicados" itens={tipos} tipo="tipo" />
    </div>
  )
}
```

```tsx
// src/app/(app)/ajustes/Fundir.tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { fundirMarcas, fundirTipos } from '@/actions/catalogo'

export function Fundir({
  titulo, itens, tipo,
}: {
  titulo: string
  itens: { id: string; nome: string }[]
  tipo: 'marca' | 'tipo'
}) {
  const router = useRouter()
  const [origem, setOrigem] = useState('')
  const [destino, setDestino] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [erro, setErro] = useState('')

  const nomeOrigem = itens.find((i) => i.id === origem)?.nome
  const nomeDestino = itens.find((i) => i.id === destino)?.nome

  async function executar() {
    setErro('')
    const r = tipo === 'marca'
      ? await fundirMarcas(origem, destino)
      : await fundirTipos(origem, destino)

    setConfirmando(false)
    if (r.erro) return setErro(r.erro)

    setOrigem('')
    setDestino('')
    router.refresh()
  }

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{titulo}</h2>

      <div className="flex items-center gap-2">
        <select value={origem} onChange={(e) => setOrigem(e.target.value)} className="flex-1 rounded-lg border p-3">
          <option value="">apagar…</option>
          {itens.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
        </select>
        <span>→</span>
        <select value={destino} onChange={(e) => setDestino(e.target.value)} className="flex-1 rounded-lg border p-3">
          <option value="">manter…</option>
          {itens.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
        </select>
      </div>

      {origem && destino && !confirmando && (
        <button onClick={() => setConfirmando(true)} className="w-full rounded-lg border p-3">
          Fundir
        </button>
      )}

      {confirmando && (
        <div className="space-y-2 rounded-lg border border-red-400 bg-red-50 p-3">
          <p>
            Todo o estoque de <strong>{nomeOrigem}</strong> passa para <strong>{nomeDestino}</strong>,
            e <strong>{nomeOrigem}</strong> deixa de existir. Isso não tem desfazer.
          </p>
          <div className="flex gap-2">
            <button onClick={executar} className="rounded border border-red-500 px-3 py-2 text-red-700">
              Confirmar fusão
            </button>
            <button onClick={() => setConfirmando(false)} className="rounded border px-3 py-2">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {erro && <p className="text-red-600">{erro}</p>}
    </section>
  )
}
```

The confirmation spells out the consequence in full because this is the one irreversible action in the system.

- [ ] **Step 6: Verify**

Create brands "Greenish" and "Grenish" with stock on each, then merge Grenish → Greenish.
Expected: Grenish disappears, all its stock sits under Greenish, and lines that matched on type/size/price collapsed into one with the balances added. Confirm the ledger still reconciles:
```sql
select i.id, i.saldo, coalesce(sum(m.quantidade), 0) as soma
  from itens_estoque i left join movimentos_estoque m on m.item_id = i.id
 group by i.id, i.saldo having i.saldo <> coalesce(sum(m.quantidade), 0);
```
Expected: zero rows.

- [ ] **Step 7: Commit point** *(owner triggers)*

```bash
git add supabase "src/app/(app)/ajustes" src/actions/catalogo.ts
git commit -m "feat: merge duplicated brands and garment types"
```

---

### Task 13: Full-run verification

- [ ] **Step 1: Unit suite**

Run: `npm test`
Expected: PASS — core tests plus `numero` (5), `parser-danfe` (7), `cabecalho` (7), `interpretar` (9), `agrupar` (6+1).

- [ ] **Step 2: Integration suite**

Run: `npm run test:db`
Expected: PASS — 11 core tests plus 5 invoice tests.

- [ ] **Step 3: Production build**

Run: `npm run build`
Expected: no type errors.

- [ ] **Step 4: End-to-end on a phone, with the real invoice**

Deploy, then from the phone: import the Maresia PDF, review, confirm, and sell one of the imported pieces.
Expected: 71 pieces land, the sale deducts from a line the invoice created, and the day close reflects it.

- [ ] **Step 5: Confirm the invariant still holds**

```sql
select i.id, i.saldo, coalesce(sum(m.quantidade), 0) as soma_movimentos
  from public.itens_estoque i
  left join public.movimentos_estoque m on m.item_id = i.id
 group by i.id, i.saldo
having i.saldo <> coalesce(sum(m.quantidade), 0);
```
Expected: zero rows.

- [ ] **Step 6: Check the AI quota was barely touched**

In Google AI Studio, look at the usage for the day.
Expected: **zero calls** if every invoice used the deterministic path. A non-zero count means an unknown layout appeared — worth knowing, not worth fixing blindly.

---

## Known limits of this phase

- **The parser is calibrated on one issuer.** Sand Beach/Maresia is proven by fixture. Any other supplier exercises the Gemini path until a sample arrives and earns its own parser branch.
- **Scanned PDFs have no text layer.** `unpdf` returns nothing and Gemini handles it, at the cost of an API call and lower precision on numbers. The review screen's total check is the safety net.
- **Alias learning trusts the operator.** Confirming the wrong garment type teaches the dictionary a wrong mapping. It is editable afterwards, but the stock lines already created are corrected only by merge or adjustment.
