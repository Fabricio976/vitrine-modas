import { describe, it, expect, vi } from 'vitest'
import { classificarErroSessao, verificar, criarPortao, type LeitorSessao } from '@/lib/sessao/portao'

/** Reproduz o formato de erro do auth-js sem depender do pacote transitivo. */
function erroDoAuth(name: string) {
  const e = new Error('falha simulada')
  e.name = name
  return e
}

function leitor(resposta: { session: unknown | null; error: unknown }): LeitorSessao {
  return { getSession: async () => ({ data: { session: resposta.session }, error: resposta.error }) }
}

describe('classificarErroSessao', () => {
  it('reconhece falha de rede', () => {
    expect(classificarErroSessao(erroDoAuth('AuthRetryableFetchError'))).toBe('rede')
  })

  it('reconhece sessão morta', () => {
    expect(classificarErroSessao(erroDoAuth('AuthApiError'))).toBe('sessao-morta')
    expect(classificarErroSessao(erroDoAuth('AuthSessionMissingError'))).toBe('sessao-morta')
  })

  it('erro desconhecido não vira sessão morta', () => {
    expect(classificarErroSessao(erroDoAuth('AlgoNovoQueNaoExisteHoje'))).toBe('inesperado')
    expect(classificarErroSessao(null)).toBe('inesperado')
  })
})

describe('verificar', () => {
  it('caso 1 e 2: sessão presente libera', async () => {
    const v = await verificar(leitor({ session: { access_token: 'x' }, error: null }))
    expect(v).toEqual({ estado: 'liberado' })
  })

  it('caso 5 e 6: nunca houve login neste aparelho', async () => {
    const v = await verificar(leitor({ session: null, error: null }))
    // 'ausente', não 'expirou': dizer "sua sessão expirou" para quem nunca
    // entrou seria mensagem falsa.
    expect(v).toEqual({ estado: 'sem-sessao', motivo: 'ausente' })
  })

  it('caso 3: refresh recusado é sessão que expirou', async () => {
    const v = await verificar(leitor({ session: null, error: erroDoAuth('AuthApiError') }))
    expect(v).toEqual({ estado: 'sem-sessao', motivo: 'expirou' })
  })

  it('caso 4: falha de rede NÃO vira sem-sessao', async () => {
    const erro = erroDoAuth('AuthRetryableFetchError')
    const v = await verificar(leitor({ session: null, error: erro }))
    expect(v).toEqual({ estado: 'indefinido', motivo: 'rede', erro })
  })

  it('erro inesperado também não vira sem-sessao', async () => {
    const erro = erroDoAuth('AlgoNovo')
    const v = await verificar(leitor({ session: null, error: erro }))
    expect(v).toEqual({ estado: 'indefinido', motivo: 'inesperado', erro })
  })
})

describe('criarPortao', () => {
  it('chamadas concorrentes compartilham um único getSession', async () => {
    let chamadas = 0
    const portao = criarPortao({
      getSession: async () => {
        chamadas++
        return { data: { session: { access_token: 'x' } }, error: null }
      },
    })

    const [a, b, c] = await Promise.all([portao.aguardar(), portao.aguardar(), portao.aguardar()])

    expect(chamadas).toBe(1)
    expect(a).toEqual({ estado: 'liberado' })
    expect(b).toEqual(a)
    expect(c).toEqual(a)
  })

  it('memoriza "liberado": não chama getSession de novo', async () => {
    let chamadas = 0
    const portao = criarPortao({
      getSession: async () => {
        chamadas++
        return { data: { session: { access_token: 'x' } }, error: null }
      },
    })

    await portao.aguardar()
    await portao.aguardar()

    expect(chamadas).toBe(1)
  })

  it('NÃO memoriza "sem-sessao": login sem reload de página precisa ser visto na próxima chamada', async () => {
    // Reproduz o bug real: GuardaSessao chama aguardarSessao() em /login (sem
    // sessão ainda), o usuário loga, a Server Action faz redirect('/') como
    // navegação client-side (sem recarregar o módulo JS) — se o portão
    // tivesse cacheado 'sem-sessao' aqui, toda tela com SWR depois do login
    // continuaria vendo "sem sessão" até um F5 manual.
    let logado = false
    const portao = criarPortao({
      getSession: async () => logado
        ? { data: { session: { access_token: 'x' } }, error: null }
        : { data: { session: null }, error: null },
    })

    const antesDoLogin = await portao.aguardar()
    expect(antesDoLogin).toEqual({ estado: 'sem-sessao', motivo: 'ausente' })

    logado = true // login aconteceu, sem reload de página
    const depoisDoLogin = await portao.aguardar()
    expect(depoisDoLogin).toEqual({ estado: 'liberado' })
  })

  it('NÃO memoriza indefinido: tenta de novo quando a rede volta', async () => {
    let chamadas = 0
    const erroRede = Object.assign(new Error('offline'), { name: 'AuthRetryableFetchError' })
    const portao = criarPortao({
      getSession: async () => {
        chamadas++
        return chamadas === 1
          ? { data: { session: null }, error: erroRede }
          : { data: { session: { access_token: 'x' } }, error: null }
      },
    })

    const primeiro = await portao.aguardar()
    const segundo = await portao.aguardar()

    expect(primeiro.estado).toBe('indefinido')
    expect(segundo).toEqual({ estado: 'liberado' })
    expect(chamadas).toBe(2)
  })

  it('estoura o timeout como indefinido{rede}, nunca como sem-sessao', async () => {
    vi.useFakeTimers()
    try {
      const portao = criarPortao({ getSession: () => new Promise(() => {}) }, 3000)
      const promessa = portao.aguardar()
      await vi.advanceTimersByTimeAsync(3000)
      const v = await promessa
      expect(v.estado).toBe('indefinido')
      expect(v).toMatchObject({ motivo: 'rede' })
    } finally {
      vi.useRealTimers()
    }
  })
})
