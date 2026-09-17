import type { ReactNode } from 'react'
import { IconeCheck } from './Icones'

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
