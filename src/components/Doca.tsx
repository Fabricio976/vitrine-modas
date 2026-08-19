'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { IconeCarrinho, IconeCaixa, IconePrancheta, IconeGrafico } from './Icones'

const ITENS = [
  { href: '/', rotulo: 'Vender', Icone: IconeCarrinho },
  { href: '/estoque', rotulo: 'Estoque', Icone: IconeCaixa },
  { href: '/dia', rotulo: 'Dia', Icone: IconePrancheta },
  { href: '/mais', rotulo: 'Mais', Icone: IconeGrafico },
] as const

/** Nome do evento que a Doca dispara ao tocar na seção onde o usuário já está. */
export const EVENTO_REINICIAR_SECAO = 'doca:reiniciar-secao'

export function Doca() {
  const pathname = usePathname()

  return (
    <nav className="doca">
      {ITENS.map(({ href, rotulo, Icone }) => {
        const ativo = href === '/' ? pathname === '/' : pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            className={`item${ativo ? ' ativo' : ''}`}
            onClick={() => {
              // Ja esta nessa secao: o Link nao navega (mesma rota), entao a
              // pagina nunca remonta pra voltar sozinha ao passo principal. O
              // evento e o gatilho que cada tela usa pra resetar seu proprio
              // estado — ex.: sair do "toque 3" de Vender e voltar pra "qual marca?".
              if (ativo) window.dispatchEvent(new CustomEvent(EVENTO_REINICIAR_SECAO))
            }}
          >
            <span className="glifo">
              <Icone />
            </span>
            {rotulo}
          </Link>
        )
      })}
    </nav>
  )
}
