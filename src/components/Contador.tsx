'use client'

import { IconeMenos, IconeMais } from './Icones'

/** Stepper +/- com os botões em círculo, ao redor do valor. */
export function Contador({
  valor,
  minimo = 0,
  onMudar,
}: {
  valor: number
  minimo?: number
  onMudar: (valor: number) => void
}) {
  const noMinimo = valor <= minimo

  return (
    <div className="flex items-center justify-center gap-4">
      <button
        type="button"
        aria-label="Diminuir quantidade"
        className="contador-botao"
        onClick={() => onMudar(Math.max(minimo, valor - 1))}
        disabled={noMinimo}
      >
        <IconeMenos width={16} height={16} />
      </button>
      <span className="min-w-[2.5rem] text-center text-[19px] font-bold tabular-nums">{valor}</span>
      <button
        type="button"
        aria-label="Aumentar quantidade"
        className="contador-botao"
        onClick={() => onMudar(valor + 1)}
      >
        <IconeMais width={16} height={16} />
      </button>
    </div>
  )
}
