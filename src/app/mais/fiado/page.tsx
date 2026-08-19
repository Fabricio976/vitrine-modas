'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import Link from 'next/link'
import { Doca } from '@/components/Doca'
import { listarDevedores } from '@/actions/fiado'

function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function PaginaFiado() {
  const { data: devedores = [], isLoading: carregando } = useSWR(chaves.fiadoDevedores(), listarDevedores)

  const totalAReceber = devedores.reduce((acc, d) => acc + d.saldo, 0)

  return (
    <div className="tela-app">
      <div className="topo">
        <span className="titulo">Fiado</span>
        <span className="direita">
          {devedores.length} pessoa{devedores.length === 1 ? '' : 's'}
        </span>
      </div>
      <div className="corpo comdoca">
        <div className="heroi">
          <span className="rot">A receber</span>
          <span className="cifra">R$ {formatarReal(totalAReceber)}</span>
          <div className="apoio">não entra no caixa até ser pago</div>
        </div>

        {carregando ? (
          <div className="miolo-vazio">
            <div className="destaque">Carregando…</div>
          </div>
        ) : devedores.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Ninguém devendo</div>
          </div>
        ) : (
          <>
            <div className="cartao lista">
              {devedores.map((d) => (
                <Link key={d.id} href={`/mais/fiado/${d.id}`} className="linha-clicavel">
                  <div className="info">
                    <div className="nome">{d.nome}</div>
                    <div className="sub">
                      {d.desde ? `desde ${d.desde.slice(8, 10)}/${d.desde.slice(5, 7)} · ${d.dias} dia${d.dias === 1 ? '' : 's'}` : ''}
                    </div>
                  </div>
                  <div className="valor">{formatarReal(d.saldo)}</div>
                </Link>
              ))}
            </div>
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>
                A lista vem da <strong style={{ display: 'inline' }}>mais antiga para a mais nova</strong>, não da maior
                para a menor — dívida velha é a que costuma virar prejuízo.
              </span>
            </div>
          </>
        )}
      </div>
      <Doca />
    </div>
  )
}
