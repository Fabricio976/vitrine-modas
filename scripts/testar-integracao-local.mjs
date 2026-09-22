// Roda os testes de integração contra o Supabase LOCAL (docker-compose.yml).
//
// Existe porque `.env.local` deste projeto guarda as credenciais de PRODUÇÃO —
// o projeto nunca teve staging. `npm run test:db` carrega esse arquivo, então
// rodar a suíte por ele cria e apaga peças de teste no estoque real da loja.
//
// As chaves abaixo são as demo do Supabase local (`iss: supabase-demo`),
// públicas e idênticas em qualquer máquina — as mesmas do topo do
// docker-compose.yml. Não há segredo aqui.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ambiente = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0',
  SUPABASE_SERVICE_ROLE_KEY:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU',
  TESTE_EMAIL: 'teste-local@vitrinemodas.com',
  TESTE_SENHA: 'teste12345',
}

// Chama o vitest pelo próprio node, sem `shell: true`: no Windows um
// spawn('npx', ...) exigiria shell, e aí os argumentos entram concatenados sem
// escape (DEP0190).
const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url))

const filho = spawn(
  process.execPath,
  [vitest, 'run', '--config', 'vitest.integracao.config.mts', ...process.argv.slice(2)],
  { stdio: 'inherit', env: ambiente },
)

filho.on('exit', (codigo) => process.exit(codigo ?? 1))
