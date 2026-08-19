import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integracao/**/*.test.ts'],
    testTimeout: 20_000,
    // Uma conexão de banco por vez: os testes compartilham o mesmo projeto
    // Supabase, e execução paralela tornaria as contagens não determinísticas.
    fileParallelism: false,
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})