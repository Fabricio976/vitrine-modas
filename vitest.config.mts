import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/integracao/**'],
    // A máquina de desenvolvimento está em -03, o mesmo offset da loja: sem
    // fixar o fuso, um código que esquece FUSO_LOJA e usa o do processo passa
    // em todos os testes de data. Produção (Netlify/Edge) roda em UTC.
    env: { TZ: 'UTC' },
    // Teste que termina sem nenhum expect executado passa calado: um
    // `for (x of lista) expect(...)` com a lista vazia fica verde sem conferir nada.
    expect: { requireAssertions: true },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
