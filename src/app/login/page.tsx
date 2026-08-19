'use client'

import { Suspense, useActionState } from 'react'
import { useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { entrar, type EstadoLogin } from '@/actions/auth'

const ESTADO_INICIAL: EstadoLogin = { erro: '' }

/** Isolado num componente próprio porque useSearchParams exige um Suspense boundary. */
function AvisoSessaoExpirada({ escondido }: { escondido: boolean }) {
  const searchParams = useSearchParams()
  if (escondido || searchParams.get('motivo') !== 'sessao') return null

  return (
    <div className="aviso atencao">
      <span className="icone">!</span>
      <span>Sua sessão expirou. Entre novamente para continuar.</span>
    </div>
  )
}

export default function PaginaLogin() {
  const [estado, acao, pendente] = useActionState(entrar, ESTADO_INICIAL)

  return (
    <div className="tela-app">
      <div className="corpo" style={{ justifyContent: 'center', gap: 22, padding: '26px 22px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
          <div
            style={{
              width: 104,
              borderRadius: 18,
              overflow: 'hidden',
              boxShadow: '0 8px 26px -8px rgba(0,0,0,.8)',
            }}
          >
            <Image src="/logo.png" alt="Vitrine Modas" width={363} height={413} style={{ width: '100%', height: 'auto', display: 'block' }} priority />
          </div>
        </div>

        <Suspense fallback={null}>
          <AvisoSessaoExpirada escondido={Boolean(estado.erro)} />
        </Suspense>

        <form action={acao} style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div className="campo">
            <label htmlFor="email">E-mail</label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="username"
              className="entrada"
              placeholder="loja@vitrinemodas.com"
            />
          </div>
          <div className="campo">
            <label htmlFor="senha">Senha</label>
            <input
              id="senha"
              name="senha"
              type="password"
              required
              autoComplete="current-password"
              className="entrada"
              placeholder="••••••••"
            />
          </div>

          {estado.erro && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{estado.erro}</span>
            </div>
          )}

          <button type="submit" disabled={pendente} className="botao">
            {pendente ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <p style={{ fontSize: 13, color: 'var(--txt3)', textAlign: 'center', margin: 0 }}>
          Esqueceu a senha? Fale com a dona da loja.
        </p>
      </div>
    </div>
  )
}
