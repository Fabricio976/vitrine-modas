import type { ReactNode } from 'react'
import { IconeSetaEsquerda } from './Icones'


export function Topo({
  titulo,
  aoVoltar,
  esquerda,
  direita,
  classeDireita,
}: {
  titulo: ReactNode
  aoVoltar?: () => void
  esquerda?: ReactNode
  direita?: ReactNode
  classeDireita?: string
}) {
  return (
    <div className="topo">
      {aoVoltar && (
        <button className="voltar" onClick={aoVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
      )}
      {esquerda}
      <span className="titulo">{titulo}</span>
      {direita !== undefined && (
        <span className={classeDireita ? `direita ${classeDireita}` : 'direita'}>{direita}</span>
      )}
    </div>
  )
}
