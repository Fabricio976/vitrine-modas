import type { ReactNode } from 'react'
import { IconeSetaDireita } from './Icones'

export function CabecalhoRecolhivel({
  titulo,
  soma,
  aberto,
  aoAlternar,
}: {
  titulo: ReactNode
  soma: ReactNode
  aberto: boolean
  aoAlternar: () => void
}) {
  return (
    <button type="button" className="diadia" onClick={aoAlternar} aria-expanded={aberto}>
      <span className="flex items-center gap-1.5">
        <IconeSetaDireita
          width={10}
          height={10}
          style={{ transform: aberto ? 'rotate(90deg)' : 'none', transition: 'transform .15s', flexShrink: 0 }}
        />
        {titulo}
      </span>
      <span className="soma">{soma}</span>
    </button>
  )
}
