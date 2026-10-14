# Vitrine Modas

Sistema de gestão de estoque desenvolvido para uma loja de roupas local, já em funcionamento.

O Vitrine Modas foi criado para facilitar a rotina da loja, reunindo em um só lugar o controle de produtos, as vendas, as compras fiadas e o catálogo de roupas.

O sistema pode ser acessado pelo navegador e instalado no celular, oferecendo uma interface adaptada para diferentes tamanhos de tela e suporte ao uso offline. Diferente do design apenas responsivo (que estica e encolhe o mesmo site para se adequar ao PC ou celular), o sistema foi programado puramente para a experiência móvel. Se você abri-lo no computador, ele ainda manterá o comportamento e o formato visual de um celular (centralizado em uma coluna vertical na tela).
#### O que o sistema faz

- **Estoque:** cadastro e controle dos produtos e suas quantidades.
- **Vendas:** registro das vendas realizadas no balcão.
- **Fiado:** controle das compras a prazo e dos valores pendentes.
- **Catálogo:** consulta aos produtos cadastrados.
- **Leitura de código de barras:** utiliza a câmera do celular para identificar códigos de barras e agilizar a consulta e a operação com produtos.
- **Entrada por nota fiscal:** leitura de arquivos XML e PDF para facilitar o cadastro de mercadorias, com auxílio de IA quando necessário.
- **Assistente de estoque com IA:** consulta informações e sugere operações, que precisam ser confirmadas antes de serem aplicadas.

## Feito para a rotina da loja

A interface foi desenvolvida pensando no uso diário no balcão, com navegação adaptada para celulares, controles adequados para telas sensíveis ao toque e leitura de códigos de barras pela câmera do celular.

Outro ponto importante é o funcionamento offline. O sistema armazena operações pendentes no dispositivo e sincroniza os dados quando a conexão é restabelecida, reduzindo a dependência de uma internet constante.

O projeto nasceu de uma necessidade real de uma loja local e vem sendo utilizado na prática, permitindo desenvolver e ajustar funcionalidades a partir das necessidades do dia a dia.

## Tecnologias utilizadas

- Next.js 16 e React 19
- TypeScript
- Supabase e PostgreSQL
- Tailwind CSS 4
- IndexedDB para armazenamento local
- Google GenAI SDK para funcionalidades de inteligência artificial
- Vitest para testes automatizados

## Executar o projeto

É necessário ter Node.js, npm e, para utilizar o banco local, Docker instalado.

```bash
npm install
npm run dev
```

O servidor de desenvolvimento utiliza HTTPS experimental para permitir o acesso à câmera. Depois de iniciado, acesse:

`https://localhost:3000`

**Atenção:** a configuração padrão do `.env.local` aponta para o banco de produção. Para desenvolver sem interferir nos dados da loja, utilize o ambiente local descrito abaixo.

## Ambiente local

O projeto possui uma configuração Docker para executar uma instância local do banco de dados e dos serviços necessários.

```bash
npm run db:local
npm run db:local:migrate
```

Em seguida, inicie o Next.js com as variáveis de ambiente apontando para a instância local, conforme as instruções abaixo.

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 npm run dev
```

Configure também `NEXT_PUBLIC_SUPABASE_ANON_KEY` com a chave de demonstração correspondente ao ambiente local.

Para encerrar os serviços:

```bash
npm run db:local:stop
```

## Scripts disponíveis

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | Inicia o ambiente de desenvolvimento |
| `npm run build` | Gera a versão de produção |
| `npm start` | Inicia a aplicação de produção |
| `npm run lint` | Verifica problemas de lint |
| `npm test` | Executa os testes unitários |
| `npm run test:watch` | Executa os testes em modo de observação |
| `npm run test:db:local` | Executa testes de integração no banco local |
| `npm run db:local` | Inicia o ambiente local |
| `npm run db:local:stop` | Encerra o ambiente local |
| `npm run db:local:migrate` | Aplica as migrações no banco local |
| `npm run db:local:reset` | Recria o banco local do zero |
| `npm run db:push` | Aplica migrações no Supabase vinculado |
| `npm run deploy` | Gera o build e realiza o deploy no Netlify |

## Detalhes da implementação

### Aplicação offline-first

O Vitrine Modas é uma PWA (*Progressive Web App*), que pode ser instalada no celular ou computador. O armazenamento local utiliza IndexedDB para manter operações pendentes e permitir a sincronização posterior.

Os principais arquivos dessa parte estão em `lib/offline/`, com módulos responsáveis pelo armazenamento, pela fila de operações, pela sincronização e pelos vínculos entre registros locais e remotos.

### Regras de negócio no PostgreSQL

As operações de escrita e suas regras de negócio ficam principalmente em funções RPC do PostgreSQL. O Next.js atua como intermediário, tratando as respostas, traduzindo erros e atualizando o cache da aplicação.

### Assistente de estoque

O assistente utiliza o Google GenAI SDK e roda em uma Supabase Edge Function. Essa separação permite executar conversas que podem levar mais tempo do que o limite disponível para funções do Netlify no plano utilizado.

A função gera propostas de operações, mas não altera diretamente o estoque. A aplicação efetiva da proposta ocorre por meio de uma server action, após a confirmação de quem está utilizando o sistema.

O código compartilhado entre o Next.js e a Edge Function fica em `src/`, enquanto o acesso específico aos dados no ambiente Deno é implementado separadamente.

### Leitura de notas fiscais

O processamento tenta primeiro interpretar os arquivos sem utilizar IA. Os XMLs de NF-e são tratados por um parser específico, enquanto os PDFs da DANFE passam por extração e interpretação de texto.

A IA é utilizada como alternativa quando os métodos determinísticos não conseguem reconhecer o documento, como em layouts de fornecedores desconhecidos ou PDFs sem camada de texto.

### Deploy do assistente

O deploy da função é independente do deploy do site.

```bash
npx supabase functions deploy assistente --project-ref SEU_PROJECT_REF
npx supabase secrets set GEMINI_API_KEY="SUA_CHAVE"
```

A chave deve ser configurada como segredo no projeto Supabase. Não a exponha no código do frontend ou em arquivos versionados.
