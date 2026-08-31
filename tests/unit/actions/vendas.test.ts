import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { listarVendasDoDia, listarVendasDoMes } from '@/actions/vendas'
import { criarQueryMock, criarClienteMock } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

describe('listarVendasDoDia', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(listarVendasDoDia()).rejects.toThrow('Não foi possível carregar as vendas de hoje.')
  })
})

describe('listarVendasDoMes', () => {
  it('lança quando o Supabase devolve erro', async () => {
    clienteMock.mockResolvedValue(criarClienteMock({ from: () => criarQueryMock({ data: null, error: { message: 'down' } }) }) as never)
    await expect(listarVendasDoMes('2026-08-01')).rejects.toThrow('Não foi possível carregar as vendas do mês.')
  })
})
