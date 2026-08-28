'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { estoqueBaixo, estoqueParado, type ItemParado } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

function rotuloAcabando(item: ItemParado): { texto: string; classe: string } {
  if (item.saldo === 0) return { texto: 'esgotado', classe: 'perigo' }
  return { texto: `resta ${item.saldo}`, classe: 'atencao' }
}

function rotuloParado(item: ItemParado): string {
  if (item.diasSemVenda === null) return 'nunca vendeu'
  return `há ${item.diasSemVenda} dias`
}

export default function PaginaRepor() {
  const router = useRouter()
  const { data: baixo = [], isLoading: l1, error: e1 } = useSWR(chaves.reporBaixo(), estoqueBaixo)
  const { data: parado = [], isLoading: l2, error: e2 } = useSWR(chaves.reporParado(), estoqueParado)
  const carregando = l1 || l2
  const erroCarregamento = e1 ?? e2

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
            <div className="passo">Acabando ou esgotado</div>
            {baixo.length === 0 ? (
              <div className="miolo-vazio">
                <div className="destaque">Nada acabando</div>
              </div>
            ) : (
              <div className="cartao lista">
                {baixo.map((item, i) => {
                  const r = rotuloAcabando(item)
                  return (
                    <div className="linha" key={i}>
                      <div className="info">
                        <div className="nome">
                          {item.tipo} {item.marca} {item.tamanho ?? ''}
                        </div>
                        <div className="sub">R$ {formatarReal(item.preco)}</div>
                      </div>
                      <span className={`chip ${r.classe}`}>{r.texto}</span>
                    </div>
                  )
                })}
              </div>
            )}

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
