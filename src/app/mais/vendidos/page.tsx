'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { maisVendidos } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

export default function PaginaMaisVendidos() {
  const router = useRouter()
  const { data: itens = [], isLoading: carregando, error: erroCarregamento } = useSWR(chaves.vendidosTop(), () => maisVendidos(20))

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Mais vendidos</span>
      </div>
      <div className="corpo">
        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando ? (
          <Carregando />
        ) : itens.length === 0 ? (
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
                <span className="chip ouro">
                  {item.vendidas} vendida{item.vendidas === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
