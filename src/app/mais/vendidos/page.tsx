'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { maisVendidos } from '@/actions/relatorios'

function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function PaginaMaisVendidos() {
  const router = useRouter()
  const { data: itens = [], isLoading: carregando } = useSWR(chaves.vendidosTop(), () => maisVendidos(20))

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          ‹
        </button>
        <span className="titulo">Mais vendidos</span>
      </div>
      <div className="corpo">
        {carregando ? (
          <div className="miolo-vazio">
            <div className="destaque">Carregando…</div>
          </div>
        ) : itens.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Sem vendas ainda</div>
          </div>
        ) : (
          <div className="cartao lista">
            {itens.map((item, i) => (
              <div className="linha" key={i}>
                <div className="info">
                  <div className="nome">
                    {item.tipo} {item.marca} {item.tamanho ?? ''}
                  </div>
                  <div className="sub">
                    R$ {formatarReal(item.preco)} · {formatarReal(item.receita)} em receita
                  </div>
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
