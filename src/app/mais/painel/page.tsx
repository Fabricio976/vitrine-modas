'use client'

import { useState, type CSSProperties } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { Doca } from '@/components/Doca'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { inicioDoMesNaLoja, FUSO_LOJA } from '@/lib/data'
import { rotuloMes, mesAnterior } from '@/lib/mes'
import { resumoDoMes, vendasPorDia, receitaPorMarca, type ResumoMes } from '@/actions/relatorios'
import { listarVendasDoMes } from '@/actions/vendas'
import { formatarReal } from '@/lib/formatar'

function formatarInteiro(v: number): string {
  return Math.round(v).toLocaleString('pt-BR')
}

function formatarCompacto(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace('.', ',')} mil`
  return formatarInteiro(v)
}

function rotuloMesCurto(mesIso: string): string {
  const texto = new Date(`${mesIso}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'short', timeZone: FUSO_LOJA })
  return texto.replace('.', '')
}

function rotuloDiaCurto(dia: string): string {
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO_LOJA })
}

type MesEvolucao = { mesIso: string; resumo: ResumoMes | null }

export default function PaginaPainel() {
  const [aba, setAba] = useState<'mes' | 'evolucao'>('mes')

  const mesIso = inicioDoMesNaLoja()
  const mesAnteriorIso = mesAnterior(mesIso)

  const { data: resumoAtual, isLoading: l1, error: e1 } = useSWR(chaves.painelResumo(mesIso), () => resumoDoMes(mesIso))
  const { data: resumoAnterior, isLoading: l2, error: e2 } = useSWR(chaves.painelResumo(mesAnteriorIso), () => resumoDoMes(mesAnteriorIso))
  const { data: diario = [], isLoading: l3, error: e3 } = useSWR(chaves.painelDiario(), () => vendasPorDia(14))
  const { data: vendasDoMes = [], isLoading: l4, error: e4 } = useSWR(chaves.diaVendasDoMes(mesIso), () => listarVendasDoMes(mesIso))
  const { data: porMarca = [], isLoading: l5, error: e5 } = useSWR(chaves.painelPorMarca(mesIso), () => receitaPorMarca(mesIso))

  const qtdVendas = vendasDoMes.filter((v) => v.status === 'concluida').length

  const mesesIso: string[] = []
  let cursor = mesIso
  for (let i = 0; i < 6; i++) {
    mesesIso.unshift(cursor)
    cursor = mesAnterior(cursor)
  }

  const { data: resumosEvolucao, isLoading: l6, error: e6 } = useSWR(
    chaves.painelEvolucao(mesesIso),
    () => Promise.all(mesesIso.map((m) => resumoDoMes(m))),
  )
  const meses: MesEvolucao[] = mesesIso.map((m, i) => ({ mesIso: m, resumo: resumosEvolucao?.[i] ?? null }))

  const carregando = l1 || l2 || l3 || l4 || l5 || l6
  const erroCarregamento = e1 ?? e2 ?? e3 ?? e4 ?? e5 ?? e6

  if (erroCarregamento) {
    return (
      <div className="tela-app">
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <AvisoErro mensagem={erroCarregamento.message} />
        </div>
        <Doca />
      </div>
    )
  }

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <Carregando />
        </div>
        <Doca />
      </div>
    )
  }

  const receitaAtual = resumoAtual?.receitaLiquida ?? 0
  const pecasAtual = resumoAtual?.pecas ?? 0
  const pecasAnterior = resumoAnterior?.pecas ?? 0
  const deltaPecas = pecasAtual - pecasAnterior
  const ticketMedio = qtdVendas > 0 ? receitaAtual / qtdVendas : 0

  const maxDiario = Math.max(1, ...diario.map((d) => d.total))
  const picoDiaIndex = diario.reduce((melhor, d, i) => (d.total > diario[melhor].total ? i : melhor), 0)
  const diasSemVenda = diario.filter((d) => d.total === 0).length

  const maxMensal = Math.max(1, ...meses.map((m) => m.resumo?.receitaLiquida ?? 0))
  const picoMesIndex = meses.reduce(
    (melhor, m, i) => ((m.resumo?.receitaLiquida ?? 0) > (meses[melhor].resumo?.receitaLiquida ?? 0) ? i : melhor),
    0,
  )

  // Mês com desconto fora da curva: se algum mês descontou proporcionalmente
  // bem mais que a média dos outros, vale avisar — é sinal de venda barateada,
  // não de venda fraca.
  const razoesDesconto = meses
    .filter((m) => (m.resumo?.receitaBruta ?? 0) > 0)
    .map((m) => ({ mesIso: m.mesIso, razao: (m.resumo!.desconto) / m.resumo!.receitaBruta }))
  let mesDescontoAlto: string | null = null
  if (razoesDesconto.length >= 3) {
    const maior = razoesDesconto.reduce((a, b) => (b.razao > a.razao ? b : a))
    const outras = razoesDesconto.filter((r) => r.mesIso !== maior.mesIso)
    const mediaOutras = outras.reduce((acc, r) => acc + r.razao, 0) / outras.length
    if (maior.razao > 0.03 && maior.razao > mediaOutras * 1.5) mesDescontoAlto = maior.mesIso
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <span className="titulo">Painel</span>
        <span className="direita">{aba === 'mes' ? rotuloMes(mesIso) : '6 meses'}</span>
      </div>
      <div className="corpo comdoca">
        <div className="opcoes duas">
          <button className={`opcao centro${aba === 'mes' ? ' escolhida' : ''}`} onClick={() => setAba('mes')}>
            Este mês
          </button>
          <button className={`opcao centro${aba === 'evolucao' ? ' escolhida' : ''}`} onClick={() => setAba('evolucao')}>
            6 meses
          </button>
        </div>

        {aba === 'mes' ? (
          <>
            <div className="heroi">
              <span className="rot">Vendido no mês</span>
              <span className="cifra">R$ {formatarReal(receitaAtual)}</span>
              <div className="apoio">
                {resumoAnterior
                  ? `${receitaAtual >= (resumoAnterior.receitaLiquida ?? 0) ? '+' : ''}${formatarReal(receitaAtual - (resumoAnterior.receitaLiquida ?? 0))} vs ${rotuloMes(mesAnteriorIso)}`
                  : rotuloMes(mesIso)}
              </div>
            </div>

            <div className="bento">
              <div className="peca">
                <span className="rot">Peças</span>
                <span className="cifra">{pecasAtual}</span>
                <div className="pe">
                  {deltaPecas >= 0 ? '+' : ''}
                  {deltaPecas} vs {rotuloMesCurto(mesAnteriorIso)}
                </div>
              </div>
              <div className="peca">
                <span className="rot">Ticket médio</span>
                <span className="cifra">{formatarInteiro(ticketMedio)}</span>
                <div className="pe">reais por venda</div>
              </div>
            </div>

            <div className="cartao">
              <span className="gtitulo">Vendas por dia · últimos {diario.length}</span>
              <div className="gbarras">
                {diario.map((d, i) => {
                  const pct = Math.round((d.total / maxDiario) * 100)
                  const estiloBarra = { '--h': `${pct}%` } as CSSProperties
                  return (
                    <div className={`col${d.total === 0 ? ' zero' : ''}`} key={d.dia}>
                      {i === picoDiaIndex && d.total > 0 && <span className="pico">{formatarInteiro(d.total)}</span>}
                      <span className="barra" style={d.total > 0 ? estiloBarra : undefined} />
                    </div>
                  )
                })}
              </div>
              <div className="geixo">
                <span>{diario.length > 0 ? rotuloDiaCurto(diario[0].dia) : ''}</span>
                {diasSemVenda > 0 && (
                  <span>
                    {diasSemVenda} dia{diasSemVenda === 1 ? '' : 's'} sem venda
                  </span>
                )}
                <span>hoje</span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="cartao">
              <span className="gtitulo">Receita e lucro por mês</span>
              <div className="gbarras empilha">
                {meses.map((m, i) => {
                  const receita = m.resumo?.receitaLiquida ?? 0
                  const lucro = m.resumo?.lucroApurado ?? 0
                  const pctAltura = Math.round((receita / maxMensal) * 100)
                  const pctParte = receita > 0 ? Math.round((Math.max(0, lucro) / receita) * 100) : 0
                  const estiloBarra = { '--h': `${pctAltura}%` } as CSSProperties
                  const estiloParte = { '--p': `${pctParte}%` } as CSSProperties
                  return (
                    <div className={`col${receita === 0 ? ' zero' : ''}`} key={m.mesIso}>
                      {i === picoMesIndex && receita > 0 && <span className="pico">{formatarCompacto(receita)}</span>}
                      <span className="barra" style={receita > 0 ? estiloBarra : undefined}>
                        {receita > 0 && <span className="parte" style={estiloParte} />}
                      </span>
                    </div>
                  )
                })}
              </div>
              <div className="geixo seis">
                {meses.map((m) => (
                  <span key={m.mesIso}>{rotuloMesCurto(m.mesIso)}</span>
                ))}
              </div>
              <div className="glegenda">
                <span className="chave">
                  <span className="amostra" style={{ background: 'var(--dado)' }} />
                  lucro
                </span>
                <span className="chave">
                  <span className="amostra" style={{ background: 'var(--trilho)' }} />
                  custo
                </span>
              </div>
            </div>

            {mesDescontoAlto && (
              <div className="aviso atencao">
                <span className="icone">!</span>
                <span>
                  <strong style={{ display: 'inline' }}>{rotuloMes(mesDescontoAlto)}</strong> rendeu menos que os
                  outros: mesma venda, mais desconto dado.
                </span>
              </div>
            )}

            <div className="cartao">
              <span className="gtitulo">Receita por marca · {rotuloMes(mesIso).toLowerCase()}</span>
              {porMarca.length === 0 ? (
                <div className="miolo-vazio">
                  <div className="destaque">Sem vendas no mês</div>
                </div>
              ) : (
                <div className="ghor">
                  {porMarca.slice(0, 8).map((m) => (
                    <div className="item" key={m.marca}>
                      <span className="rot">{m.marca}</span>
                      <span className="trilho">
                        <span
                          className="preenche"
                          style={{ width: `${Math.round((m.receita / porMarca[0].receita) * 100)}%` }}
                        />
                      </span>
                      <span className="val">{formatarInteiro(m.receita)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <Doca />
    </div>
  )
}
