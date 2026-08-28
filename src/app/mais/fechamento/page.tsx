'use client'

import React from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { inicioDoMesNaLoja } from '@/lib/data'
import { rotuloMes } from '@/lib/mes'
import { resumoDoMes, receitaPorMarca } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

export default function PaginaFechamento() {
  const router = useRouter()
  const mesIso = inicioDoMesNaLoja()

  const { data: resumo, isLoading: l1, error: e1 } = useSWR(chaves.painelResumo(mesIso), () => resumoDoMes(mesIso))
  const { data: porMarca = [], isLoading: l2, error: e2 } = useSWR(chaves.painelPorMarca(mesIso), () => receitaPorMarca(mesIso))
  const carregando = l1 || l2
  const erroCarregamento = e1 ?? e2

  const receitaBruta = resumo?.receitaBruta ?? 0
  const percentualLucro = receitaBruta > 0 ? Math.round(((resumo?.lucroApurado ?? 0) / receitaBruta) * 100) : 0

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">{rotuloMes(mesIso, true)}</span>
      </div>
      <div className="corpo">
        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando || !resumo ? (
          <Carregando />
        ) : (
          <>
            <div className="heroi">
              <span className="rot">Receita do mês</span>
              <span className="cifra">R$ {formatarReal(resumo.receitaLiquida)}</span>
              <div className="total" style={{ marginTop: 11 }}>
                <span className="rotulo">Peças vendidas</span>
                <span className="num">{resumo.pecas}</span>
              </div>
              {resumo.desconto > 0 && (
                <div className="total desconto">
                  <span>Descontos</span>
                  <span className="num">− R$ {formatarReal(resumo.desconto)}</span>
                </div>
              )}
            </div>

            <div className="cartao gcomp">
              <h4>Lucro apurado</h4>
              <div className="cifra" style={{ fontSize: 30, display: 'block', marginBottom: 14 }}>
                R$ {formatarReal(resumo.lucroApurado)}
              </div>
              <div className="trilho">
                <div className="parte" style={{ width: `${Math.min(100, Math.max(0, percentualLucro))}%` }} />
              </div>
              <div className="glegenda">
                <span className="chave">
                  <span className="amostra" style={{ background: 'var(--dado)' }} />
                  Lucro R$ {formatarReal(resumo.lucroApurado)}
                </span>
                <span className="chave">
                  <span className="amostra" style={{ background: 'var(--trilho)' }} />
                  Custo R$ {formatarReal(resumo.custoConhecido)}
                </span>
              </div>
              {resumo.pecasSemCusto > 0 && (
                <div className="aviso atencao" style={{ marginTop: 13, padding: 12 }}>
                  <span className="icone">!</span>
                  <span>
                    <strong style={{ display: 'inline' }}>{resumo.pecasSemCusto} peças sem custo</strong>. São as roupas
                    antigas, da contagem inicial. O lucro delas não entra — a receita continua exata.
                  </span>
                </div>
              )}
            </div>

            <div className="passo">Por marca</div>
            {porMarca.length === 0 ? (
              <div className="miolo-vazio">
                <div className="destaque">Sem vendas no mês</div>
              </div>
            ) : (
              <div className="cartao lista">
                {porMarca.map((m) => (
                  <div className="linha" key={m.marca}>
                    <div className="info">
                      <div className="nome">{m.marca}</div>
                      <div className="sub">
                        {m.pecas} peça{m.pecas === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="valor">{formatarReal(m.receita)}</div>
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
