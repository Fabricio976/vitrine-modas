'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { estoqueParado, type ItemParado } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

function rotuloParado(item: ItemParado): string {
  if (item.diasSemVenda === null) return 'nunca vendeu'
  return `há ${item.diasSemVenda} dias`
}

export default function PaginaRepor() {
  const router = useRouter()
  const { data: parado = [], isLoading: carregando, error: erroCarregamento } = useSWR(chaves.reporParado(), estoqueParado)

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">O que repor</span>
      </div>
      <div className="corpo">
        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando ? (
          <Carregando />
        ) : (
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
                        R$ {formatarReal(item.preco)} · {item.saldo} peça{item.saldo === 1 ? '' : 's'}
                      </div>
                    </div>
                    <span className="chip">{rotuloParado(item)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
