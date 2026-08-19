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

export function Doca() {
  const pathname = usePathname()

  return (
    <nav className="doca">
      {ITENS.map(({ href, rotulo, Icone }) => {
        const ativo = href === '/' ? pathname === '/' : pathname.startsWith(href)
        return (
          <Link key={href} href={href} className={`item${ativo ? ' ativo' : ''}`}>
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
