import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sair } from '@/actions/auth'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => { throw new Error('NEXT_REDIRECT') }),
}))

const clienteMock = vi.mocked(criarClienteServidor)

describe('sair', () => {
  it('desloga só este aparelho, não a conta inteira', async () => {
    const signOut = vi.fn(async () => ({ error: null }))
    clienteMock.mockResolvedValue({ auth: { signOut } } as never)

    // redirect() lança por design no Next; o que importa é o que veio antes.
    await expect(sair()).rejects.toThrow('NEXT_REDIRECT')

    // Sem escopo explícito o padrão do Supabase é 'global', que derrubaria a
    // sessão da atendente no outro aparelho.
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})
