'use client'

import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import Link from 'next/link'
import { Doca } from '@/components/Doca'
import { listarDevedores } from '@/actions/fiado'
import { sair } from '@/actions/auth'

export default function PaginaMais() {
  const { data: devedores } = useSWR(chaves.fiadoDevedores(), listarDevedores)
  const devendo = devedores ? devedores.length : null

  return (
    <div className="tela-app">
      <div className="topo">
        <span className="titulo">Mais</span>
      </div>
      <div className="corpo comdoca">
        <div className="opcoes">
          <Link href="/mais/painel" className="opcao destaque">
            Painel <span className="contagem">gráficos ›</span>
          </Link>
          <Link href="/mais/fiado" className="opcao">
            Fiado{' '}
            {devendo !== null && devendo > 0 && (
              <span className="chip atencao">
                {devendo} devendo
              </span>
            )}
          </Link>
          <Link href="/mais/fechamento" className="opcao">
            Fechamento do mês <span className="contagem">›</span>
          </Link>
          <Link href="/mais/repor" className="opcao">
            O que repor <span className="contagem">›</span>
          </Link>
          <Link href="/mais/vendidos" className="opcao">
            Mais vendidos <span className="contagem">›</span>
          </Link>
          <Link href="/mais/instalar" className="opcao">
            Instalar no iPhone <span className="contagem">›</span>
          </Link>
          <Link href="/mais/duplicados" className="opcao">
            Juntar duplicados <span className="contagem">›</span>
          </Link>
        </div>

        <form action={sair} style={{ marginTop: 'auto' }}>
          <button type="submit" className="botao vazado">
            Sair da conta
          </button>
        </form>
      </div>
      <Doca />
    </div>
  )
}
