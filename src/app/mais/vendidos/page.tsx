'use client'

import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { maisVendidos } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { Topo } from '@/components/Topo'
import { EstadoDados } from '@/components/EstadoDados'
import { plural } from '@/lib/plural'

export default function PaginaMaisVendidos() {
  const router = useRouter()
  const { data: itens = [], isLoading: carregando, error: erroCarregamento } = useSWR(chaves.vendidosTop(), () => maisVendidos(20))

  return (
    <div className="tela-app">
      <Topo titulo="Mais vendidos" aoVoltar={() => router.push('/mais')} />
      <div className="corpo">
        <EstadoDados erro={erroCarregamento} carregando={carregando}>
        {itens.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Sem vendas ainda</div>
          </div>
        ) : (
          <div className="cartao lista">
            {itens.map((item, i) => (
              <div className="linha" key={i}>
                <div className="info">
                  <div className="nome">{item.marca}</div>
                  <div className="sub">R$ {formatarReal(item.receita)} em receita</div>
                </div>
                <span className="chip ouro">{plural(item.vendidas, 'vendida')}</span>
              </div>
            ))}
          </div>
        )}
        </EstadoDados>
      </div>
    </div>
  )
}
