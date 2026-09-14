import type { ReactNode } from 'react'
import { IconeSetaEsquerda } from './Icones'

/**
 * A barra de título das telas.
 *
 * `aoVoltar` põe a setinha à esquerda; sem ela o título começa na borda, que é
 * o caso das telas de primeiro nível (as que têm Doca). `esquerda` é para a
 * única tela que põe outra coisa ali — o logo, em Vender.
 */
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
  /** Classes extras no bloco da direita, para quem põe controles ali em vez de texto. */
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
