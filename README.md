# Vitrine Modas

Sistema de gestão de loja de roupas (estoque, vendas, fiado, catálogo), construído como PWA offline-first.

## Arquitetura

### Offline-first (PWA)
O app é uma Progressive Web App com suporte offline completo:
- `sincronizador.tsx` — componente raiz que sincroniza operações pendentes
- `lib/offline/` — fila de operações com IndexedDB (`deposito.ts`, `fila.ts`, `sincronizar.ts`)
- Manifest PWA com ícone e configuração de app instalável

### Lógica no banco (fat database)
As regras de negócio de escrita vivem como RPCs do PostgreSQL (Supabase), não no código TypeScript. O servidor Next.js atua como um intermediário fino que traduz erros e revalida cache.

### Mobile-first para balcão
- `maximumScale: 1` para evitar zoom no iOS
- Componentes pensados para uso em balcão de loja (leitor de código de barras, interface touch)
- Tudo em português brasileiro (nomes de funções, rotas, comentários)

### IA integrada
Usa o Google GenAI SDK (`@google/genai`) para ler notas fiscais eletrônicas (DANFE em PDF) e extrair cabeçalho, marca e itens automaticamente (`src/lib/nf/gemini.ts`).

## Como rodar

```bash
npm install
npm run dev
```

O dev server sobe com HTTPS experimental (`--experimental-https`, necessário para a leitura de código de barras pela câmera). Abra `https://localhost:3000`.

### Scripts

| Script | Descrição |
| --- | --- |
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` / `npm start` | build e produção |
| `npm run lint` | ESLint |
| `npm test` / `npm run test:watch` | testes unitários (Vitest) |
| `npm run test:db` | testes de integração contra o banco (usa `.env.local`) |
| `npm run db:link` | vincula o projeto Supabase local |
| `npm run db:push` | aplica migrações pendentes no Supabase |
| `npm run deploy` | build e deploy em produção (Netlify) |

## Stack

- Next.js 16 + React 19
- Supabase (PostgreSQL + Auth)
- Tailwind CSS 4
- Google GenAI SDK
