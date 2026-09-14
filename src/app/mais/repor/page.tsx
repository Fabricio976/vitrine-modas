'use client'

import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { estoqueParado, type ItemParado } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { Topo } from '@/components/Topo'
import { EstadoDados } from '@/components/EstadoDados'
import { plural } from '@/lib/plural'

function rotuloParado(item: ItemParado): string {
  if (item.diasSemVenda === null) return 'nunca vendeu'
  return `há ${item.diasSemVenda} dias`
}

export default function PaginaRepor() {
  const router = useRouter()
  const { data: parado = [], isLoading: carregando, error: erroCarregamento } = useSWR(chaves.reporParado(), estoqueParado)

  return (
    <div className="tela-app">
      <Topo titulo="O que repor" aoVoltar={() => router.push('/mais')} />
      <div className="corpo">
        <EstadoDados erro={erroCarregamento} carregando={carregando}>
          <>
            <div className="passo">Parado há muito tempo</div>
            {parado.length === 0 ? (
              <div className="miolo-vazio">
                <div className="destaque">Nada parado</div>
              </div>
            ) : (
              <div className="cartao lista">
                {parado.map((item, i) => (
                  <div className="linha" key={i}>
                    <div className="info">
                      <div className="nome">
                        {item.tipo} {item.marca} {item.tamanho ?? ''}
                      </div>
                      <div className="sub">
                        R$ {formatarReal(item.preco)} · {plural(item.saldo, 'peça')}
                      </div>
                    </div>
                    <span className="chip">{rotuloParado(item)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        </EstadoDados>
      </div>
    </div>
  )
}
