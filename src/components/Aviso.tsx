import type { ReactNode } from 'react'
import { IconeCheck } from './Icones'

/** Os quatro tons de aviso do app, cada um com o glifo que já era escrito à mão. */
export type TomAviso = 'erro' | 'atencao' | 'ouro' | 'ok'

const GLIFO: Record<TomAviso, ReactNode> = {
  erro: '!',
  atencao: '!',
  ouro: 'i',
  ok: <IconeCheck width={12} height={12} />,
}

export function Aviso({
  tom,
  glifo,
  className,
  children,
}: {
  tom: TomAviso
  /** Sobrescreve o glifo do tom — a conferência de nota usa "?" para o que ela não sabe. */
  glifo?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={className ? `aviso ${tom} ${className}` : `aviso ${tom}`}>
      <span className="icone">{glifo ?? GLIFO[tom]}</span>
      <span>{children}</span>
    </div>
  )
}
