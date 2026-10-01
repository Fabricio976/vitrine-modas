'use client'

import { use, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { useRouter } from 'next/navigation'
import { FUSO_LOJA } from '@/lib/data'
import { rotuloMes, mesDaUrl } from '@/lib/mes'
import { resumoDoMes, receitaPorMarca, pecasVendidasDaMarca } from '@/actions/relatorios'
import { formatarReal } from '@/lib/moeda'
import { Topo } from '@/components/Topo'
import { EstadoDados } from '@/components/EstadoDados'
import { AvisoErro } from '@/components/AvisoErro'
import { CabecalhoRecolhivel } from '@/components/CabecalhoRecolhivel'
import { plural } from '@/lib/plural'
import { alternarNoConjunto } from '@/lib/conjunto'

function rotuloDiaCurto(dia: string): string {
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO_LOJA })
}

export default function PaginaFechamento({
  searchParams,
}: {
  searchParams: Promise<{ [chave: string]: string | string[] | undefined }>
}) {
  const router = useRouter()
  const { mes, de } = use(searchParams)
  const mesIso = mesDaUrl(mes)
  // O Dia abre o fechamento do mês que está mostrando; voltar para Mais
  // tiraria a pessoa da seção de onde ela veio.
  const aoVoltar = () => router.push(de === 'dia' ? '/dia' : '/mais')

  if (!mesIso) {
    return (
      <div className="tela-app">
        <Topo titulo="Fechamento" aoVoltar={aoVoltar} />
        <div className="corpo">
          <AvisoErro mensagem="O endereço pede um mês que não existe." />
        </div>
      </div>
    )
  }

  return <Fechamento mesIso={mesIso} aoVoltar={aoVoltar} />
}

function Fechamento({ mesIso, aoVoltar }: { mesIso: string; aoVoltar: () => void }) {
  const [marcasAbertas, setMarcasAbertas] = useState<Set<string>>(new Set())

  const { data: resumo, isLoading: l1, error: e1 } = useSWR(chaves.painelResumo(mesIso), () => resumoDoMes(mesIso))
  const { data: porMarca = [], isLoading: l2, error: e2 } = useSWR(chaves.painelPorMarca(mesIso), () => receitaPorMarca(mesIso))
  const carregando = l1 || l2
  const erroCarregamento = e1 ?? e2

  const receitaBruta = resumo?.receitaBruta ?? 0
  const percentualLucro = receitaBruta > 0 ? Math.round(((resumo?.lucroApurado ?? 0) / receitaBruta) * 100) : 0

  return (
    <div className="tela-app">
      <Topo titulo={rotuloMes(mesIso, true)} aoVoltar={aoVoltar} />
      <div className="corpo">
        <EstadoDados erro={erroCarregamento} carregando={carregando}>
          {!resumo ? (
            // resumoDoMes devolve null quando a view não tem linha do mês: nenhuma
            // venda e nenhum fiado recebido. Esperar o resumo aparecer deixava o
            // spinner girando para sempre num mês vazio aberto pelo Dia.
            <div className="miolo-vazio">
              <div className="destaque">Nenhuma venda neste mês</div>
            </div>
          ) : (<>
            <div className="heroi">
              <span className="rot">Receita do mês</span>
              <span className="cifra">R$ {formatarReal(resumo.receitaLiquida)}</span>
              <div className="total mt-[11px]">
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
              <div className="cifra text-[30px] block mb-[14px]">
                R$ {formatarReal(resumo.lucroApurado)}
              </div>
              <div className="trilho">
                <div className="parte" style={{ width: `${Math.min(100, Math.max(0, percentualLucro))}%` }} />
              </div>
              <div className="glegenda">
                <span className="chave">
                  <span className="amostra bg-dado" />
                  Lucro R$ {formatarReal(resumo.lucroApurado)}
                </span>
                <span className="chave">
                  <span className="amostra bg-trilho" />
                  Custo R$ {formatarReal(resumo.custoConhecido)}
                </span>
              </div>
            </div>
            <div className="passo">Por marca</div>
            {porMarca.length === 0 ? (
              <div className="miolo-vazio">
                <div className="destaque">Sem vendas no mês</div>
              </div>
            ) : (
              <div className="cartao lista">
                {porMarca.map((m) => {
                  const aberta = marcasAbertas.has(m.marcaId)
                  return (
                    <div key={m.marcaId}>
                      <CabecalhoRecolhivel
                        titulo={m.marca}
                        soma={`${plural(m.pecas, 'peça')} · R$ ${formatarReal(m.receita)}`}
                        aberto={aberta}
                        aoAlternar={() => setMarcasAbertas((atual) => alternarNoConjunto(atual, m.marcaId))}
                      />
                      {aberta && <PecasDaMarca mesIso={mesIso} marcaId={m.marcaId} />}
                    </div>
                  )
                })}
              </div>
            )}
          </>)}
        </EstadoDados>
      </div>
    </div>
  )
}

function PecasDaMarca({ mesIso, marcaId }: { mesIso: string; marcaId: string }) {
  const { data: pecas = [], isLoading, error } = useSWR(
    chaves.painelPecasDaMarca(mesIso, marcaId),
    () => pecasVendidasDaMarca(mesIso, marcaId),
  )

  return (
    <EstadoDados erro={error} carregando={isLoading}>
      {pecas.length === 0 ? (
        // A marca só aparece no fechamento com receita no mês, mas essa
        // receita pode ser só fiado de venda antiga pago agora: nenhuma
        // peça dela saiu da loja neste mês.
        <div className="linha">
          <div className="info">
            <div className="sub">Nenhuma peça saiu da loja neste mês</div>
          </div>
        </div>
      ) : pecas.map((p) => (
        <div className="linha" key={p.id}>
          <div className="info">
            <div className="nome">{p.descricao}</div>
            <div className="sub">{rotuloDiaCurto(p.dia)} · {p.hora}</div>
          </div>
          <div className="valor">{formatarReal(p.valor)}</div>
        </div>
      ))}
    </EstadoDados>
  )
}
