# Vitrine Modas

Sistema de gestão de loja de roupas (estoque, vendas, fiado, catálogo), construído como PWA offline-first.

## Arquitetura

### Offline-first (PWA)
O app é uma Progressive Web App com suporte offline completo:
- `sincronizador.tsx` — componente raiz que sincroniza operações pendentes
- `lib/offline/` — fila de operações com IndexedDB (`deposito.ts`, `fila.ts`, `sincronizar.ts`, `vinculos.ts`)
- Manifest PWA com ícone e configuração de app instalável

### Lógica no banco (fat database)
As regras de negócio de escrita vivem como RPCs do PostgreSQL (Supabase), não no código TypeScript. O servidor Next.js atua como um intermediário fino que traduz erros e revalida cache.

### Mobile-first para balcão
- `maximumScale: 1` para evitar zoom no iOS
- Componentes pensados para uso em balcão de loja (leitor de código de barras, interface touch)
- Tudo em português brasileiro (nomes de funções, rotas, comentários)

### IA integrada
A leitura da nota fiscal é determinística primeiro (`src/lib/nf/index.ts`): o XML da NF-e vai direto para o parser, e o PDF da DANFE passa por um parser de texto que reconhece o fornecedor principal da loja. O Google GenAI SDK (`@google/genai`, `src/lib/nf/gemini.ts`) só entra quando o parser não reconhece nada — layout de emitente desconhecido ou PDF sem camada de texto.

O mesmo SDK move o assistente de estoque (abaixo). No free tier do Gemini a cota diária se esgota em poucas mensagens de conversa.

### O assistente roda numa Edge Function, não no Next
A conversa do assistente (`/assistente`) fica em `supabase/functions/assistente/`,
e não numa server action, por um limite medido: a função do Netlify morre em
**10s** no plano Free, e uma conversa com tool calling leva de 30s a 90s. A Edge
Function do Supabase tem **150s** de wall clock, e o teto de CPU (2s) não conta
espera de rede.

O código é o MESMO do Next: `responder`, `conversa`, `proposta` e `falhas` são
importados de `src/` pelo import map do `deno.json`. O único módulo escrito para
o Deno é `fonte-supabase.ts`, porque o acesso a dados do Next depende de
`next/headers`. Por isso `supabase/functions` fica fora do `tsconfig.json`.

**Escrever continua fora dali**: a função só produz propostas. Aplicar é a server
action `aplicarProposta`, disparada pelo toque da pessoa sobre ids reais.

Deploy da função é separado do deploy do site:

```bash
npx supabase functions deploy assistente --project-ref cajxluldkfqsmhvvhgup
npx supabase secrets set GEMINI_API_KEY="..."   # uma vez, e a cada troca de chave
```

Com o `.env.local` padrão (que aponta para produção), `npm run dev` já usa a
função publicada — não é preciso subir nada. Só quem estiver usando o **banco
local** precisa da função local também:

```bash
docker run --rm -p 8787:8000 --add-host=host.docker.internal:host-gateway   -v "$(pwd):/app" -w /app   -e SUPABASE_URL="http://host.docker.internal:54321"   -e SUPABASE_ANON_KEY="<anon key demo>" -e GEMINI_API_KEY="..."   denoland/deno:latest run --allow-all   --config supabase/functions/assistente/deno.json supabase/functions/assistente/index.ts
```

`supabase functions serve` **não** funciona aqui: ele exige `supabase start`,
que este projeto aposentou em favor do `docker-compose.yml` próprio.

## Como rodar

```bash
npm install
npm run dev
```

O dev server sobe com HTTPS experimental (`--experimental-https`, necessário para a leitura de código de barras pela câmera). Abra `https://localhost:3000`.

### Banco local (Docker)

O `.env.local` aponta para o Supabase de **produção**. Para mexer na UI sem tocar
nos dados da loja, suba a stack local com `npm run db:local` e passe as
variáveis inline (elas têm precedência sobre o `.env.local`):

```bash
npm run db:local          # primeira vez: npm run db:local:migrate depois
NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321" \
NEXT_PUBLIC_SUPABASE_ANON_KEY="<anon key das chaves demo do docker-compose.yml>" \
npm run dev
```

A stack é descrita em `docker-compose.yml` e sobe só o que o app usa — Postgres
(`:54322`), Auth, PostgREST, um gateway nginx (`:54321`) e o Studio (`:54323`).
Todos os serviços são `restart: "no"`, então **nada sobe junto com o Docker
Desktop**: ligue com `npm run db:local` (ou o botão de play do grupo
`vitrine-modas`) e desligue com `npm run db:local:stop`.

O Studio e o pg-meta respondem por ~400 MB dos ~530 MB da stack. Quando só
precisar do app rodando, suba o essencial (~130 MB):

```bash
docker compose up -d db auth rest gateway
```

### Scripts

| Script | Descrição |
| --- | --- |
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` / `npm start` | build e produção |
| `npm run lint` | ESLint |
| `npm test` / `npm run test:watch` | testes unitários (Vitest) |
| `npm run test:db` | testes de integração contra o banco do `.env.local` — que é **produção** |
| `npm run test:db:local` | testes de integração no banco local (Docker) |
| `npm run db:link` | vincula o projeto Supabase local |
| `npm run db:push` | aplica migrações pendentes no Supabase |
| `npm run db:local` | sobe o Supabase local (Docker) |
| `npm run db:local:stop` | para o Supabase local, preservando os dados |
| `npm run db:local:migrate` | aplica as migrações no banco local |
| `npm run db:local:reset` | apaga o banco local e recria do zero |
| `npm run deploy` | build e deploy em produção (Netlify) |

## Stack

- Next.js 16 + React 19
- Supabase (PostgreSQL + Auth)
- Tailwind CSS 4
- Google GenAI SDK
