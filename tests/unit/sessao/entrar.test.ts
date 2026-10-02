import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { criarClienteBrowser } from '@/lib/supabase/client'
import { entrar } from '@/lib/sessao/entrar'

vi.mock('@/lib/supabase/client', () => ({ criarClienteBrowser: vi.fn() }))

const clienteMock = vi.mocked(criarClienteBrowser)
const replace = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('window', { location: { replace } })
})

afterEach(() => {
  vi.unstubAllGlobals()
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

function supabaseRespondendo(error: unknown) {
  const signInWithPassword = vi.fn(async () => ({ error }))
  clienteMock.mockReturnValue({ auth: { signInWithPassword } } as never)
  return signInWithPassword
}

describe('entrar', () => {
  it('entra com o e-mail sem espaços e troca a página pela tela de vender', async () => {
    const signInWithPassword = supabaseRespondendo(null)

    void entrar({ erro: '' }, formularioLogin('  loja@vitrinemodas.com ', 'certa'))

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'))
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'loja@vitrinemodas.com', password: 'certa' })
  })

  it.each([
    ['e-mail só com espaços', '   ', 'certa'],
    ['senha vazia', 'loja@vitrinemodas.com', ''],
  ])('%s nem chega a chamar o Supabase', async (_caso, email, senha) => {
    const signInWithPassword = supabaseRespondendo(erroLogin('invalid_credentials'))

    const estado = await entrar({ erro: '' }, formularioLogin(email, senha))

    expect(estado).toEqual({ erro: 'Informe e-mail e senha.' })
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('senha errada fica no login com a mensagem genérica (não revela se o e-mail existe)', async () => {
    supabaseRespondendo(erroLogin('invalid_credentials'))

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'E-mail ou senha incorretos.' })
    expect(replace).not.toHaveBeenCalled()
  })

  it('e-mail não confirmado mostra mensagem distinta, não "senha incorreta"', async () => {
    supabaseRespondendo(erroLogin('email_not_confirmed'))

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'E-mail ainda não confirmado. Peça para a dona da loja confirmar seu acesso.' })
  })

  it('conta bloqueada mostra mensagem distinta', async () => {
    supabaseRespondendo(erroLogin('user_banned'))

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'Conta bloqueada. Fale com a dona da loja.' })
  })

  it.each(['over_request_rate_limit', 'over_email_send_rate_limit'])(
    'limite de tentativas (%s) pede para aguardar, não diz "senha incorreta"',
    async (codigo) => {
      supabaseRespondendo(erroLogin(codigo))

      const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

      expect(estado).toEqual({ erro: 'Muitas tentativas seguidas. Aguarde um pouco e tente de novo.' })
    },
  )

  it('sem conexão com o Supabase pede para conferir a internet, não diz "senha incorreta"', async () => {
    supabaseRespondendo(Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status: 0 }))

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'Sem conexão com o servidor. Confira a internet da loja e tente de novo.' })
  })

  it('código desconhecido não vira "senha incorreta", não vaza detalhe interno e fica registrado', async () => {
    const desconhecido = erroLogin('algo_que_nao_existe_ainda')
    supabaseRespondendo(desconhecido)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    const estado = await entrar({ erro: '' }, formularioLogin('loja@vitrinemodas.com', 'x'))

    expect(estado).toEqual({ erro: 'Não foi possível entrar agora. Tente de novo em instantes.' })
    expect(log).toHaveBeenCalledWith(expect.any(String), desconhecido)
    log.mockRestore()
  })
})
