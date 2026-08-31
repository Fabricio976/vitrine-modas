import { describe, it, expect, vi } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { sair, entrar } from '@/actions/auth'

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

function formularioLogin(email: string, senha: string) {
  const fd = new FormData()
  fd.set('email', email)
  fd.set('senha', senha)
  return fd
}

/** Reproduz o formato de erro do auth-js (código real em error.code, confirmado em error-codes.d.ts). */
function erroLogin(code: string) {
  return Object.assign(new Error('mensagem interna do Supabase'), { code })
}

describe('entrar', () => {
  it('campo vazio nem chega a chamar o Supabase', async () => {
    const signInWithPassword = vi.fn()
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('', ''))

    expect(estado).toEqual({ erro: 'Informe e-mail e senha.' })
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('e-mail não confirmado mostra mensagem distinta, não "senha incorreta"', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: erroLogin('email_not_confirmed') }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado.erro).toMatch(/confirmad/i)
    expect(estado.erro).not.toBe('E-mail ou senha incorretos.')
  })

  it('conta bloqueada mostra mensagem distinta', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: erroLogin('user_banned') }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado.erro).toMatch(/bloquead/i)
  })

  it('rate limit mostra mensagem distinta, não "senha incorreta"', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: erroLogin('over_request_rate_limit') }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado.erro).toMatch(/tentativa/i)
    expect(estado.erro).not.toBe('E-mail ou senha incorretos.')
  })

  it('senha errada de verdade continua com a mensagem genérica (não revela se o e-mail existe)', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: erroLogin('invalid_credentials') }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'E-mail ou senha incorretos.' })
  })

  it('código de erro desconhecido cai no genérico, nunca quebra nem vaza detalhe interno', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: erroLogin('algo_que_nao_existe_ainda') }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'E-mail ou senha incorretos.' })
  })

  it('login com sucesso redireciona para a tela de vender', async () => {
    const signInWithPassword = vi.fn(async () => ({ error: null }))
    clienteMock.mockResolvedValue({ auth: { signInWithPassword } } as never)

    await expect(entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'certa'))).rejects.toThrow('NEXT_REDIRECT')
  })
})
