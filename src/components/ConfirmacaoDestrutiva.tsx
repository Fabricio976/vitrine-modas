import type { ReactNode } from 'react'
import type { TomAviso } from './Aviso'

/**
 * O par "explica o estrago / Confirmar / Cancelar" das ações sem desfazer.
 *
 * O texto fica por conta de quem chama porque cada caso precisa dizer
 * exatamente o que vai sumir — é o que dá à pessoa a chance de parar a tempo.
 */
export function ConfirmacaoDestrutiva({
  tom = 'erro',
  rotuloConfirmar,
  rotuloEmAndamento,
  emAndamento = false,
  aoConfirmar,
  aoCancelar,
  rodape,
  children,
}: {
  tom?: TomAviso
  rotuloConfirmar: string
  rotuloEmAndamento: string
  emAndamento?: boolean
  aoConfirmar: () => void
  aoCancelar: () => void
  /** Entra entre o texto e os botões — é onde a falha da própria confirmação aparece. */
  rodape?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={`aviso ${tom} flex-col gap-[9px]`}>
      <span>{children}</span>
      {rodape}
      <div className="flex gap-[9px]">
        <button className="botao menor flex-1" disabled={emAndamento} onClick={aoConfirmar}>
          {emAndamento ? rotuloEmAndamento : rotuloConfirmar}
        </button>
        <button className="botao vazado menor flex-1" disabled={emAndamento} onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
