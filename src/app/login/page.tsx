'use client'

import { Suspense, useActionState, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { entrar, type EstadoLogin } from '@/actions/auth'
import { contarFila } from '@/lib/offline/deposito'
import { mensagemFilaPendente } from '@/lib/sessao/mensagens'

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

/** A fila vive no IndexedDB, então só dá para ler depois que o componente monta. */
function AvisoFilaPendente() {
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    contarFila().then((quantidade) => {
      if (vivo) setAviso(mensagemFilaPendente(quantidade))
    })
    return () => { vivo = false }
  }, [])

  if (!aviso) return null

  return (
    <div className="aviso atencao">
      <span className="icone">!</span>
      <span>{aviso}</span>
    </div>
  )
}

export default function PaginaLogin() {
  const [estado, acao, pendente] = useActionState(entrar, ESTADO_INICIAL)

  return (
    <div className="tela-app">
      <div className="corpo justify-center gap-[22px] px-[22px] py-[26px]">
        <div className="flex justify-center mb-1.5">
          <div
            className="w-26 rounded-[18px] overflow-hidden shadow-[0_8px_26px_-8px_rgba(0,0,0,0.8)]"
          >
            <Image src="/logo.png" alt="Vitrine Modas" width={363} height={413} className="w-full h-auto block" priority />
          </div>
        </div>

        <Suspense fallback={null}>
          <AvisoSessaoExpirada escondido={Boolean(estado.erro)} />
        </Suspense>
        <AvisoFilaPendente />

        <form action={acao} className="flex flex-col gap-[22px]">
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

        <p className="text-[13px] text-txt3 text-center m-0">
          Esqueceu a senha? Fale com a dona da loja.
        </p>
      </div>
    </div>
  )
}
