'use client'

import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import Link from 'next/link'
import { Doca } from '@/components/Doca'
import { Topo } from '@/components/Topo'
import { IconeAssistente } from '@/components/Icones'
import { listarDevedores } from '@/actions/fiado'
import { sair } from '@/actions/auth'

export default function PaginaMais() {
  const { data: devedores } = useSWR(chaves.fiadoDevedores(), listarDevedores)
  const devendo = devedores ? devedores.length : null

  return (
    <div className="tela-app">
      <Topo titulo="Mais" />
      <div className="corpo comdoca">
        <Link href="/assistente" className="botao">
          <IconeAssistente width={20} height={20} />
          Assistente
        </Link>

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
          <Link href="/mais/simular" className="opcao">
            Simular preços <span className="contagem">›</span>
          </Link>
          <Link href="/mais/repor" className="opcao">
            O que repor <span className="contagem">›</span>
          </Link>
          <Link href="/mais/vendidos" className="opcao">
            Mais vendidos <span className="contagem">›</span>
          </Link>
          <Link href="/mais/duplicados" className="opcao">
            Juntar duplicados <span className="contagem">›</span>
          </Link>
        </div>

        <form action={sair} className="mt-auto">
          <button type="submit" className="botao vazado">
            Sair da conta
          </button>
        </form>
      </div>
      <Doca />
    </div>
  )
}
