'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarVendas, invalidarFiado } from '@/lib/cache/invalidar'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { EstadoDados } from '@/components/EstadoDados'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { Topo } from '@/components/Topo'
import { IconeSetaEsquerda, IconeSetaDireita } from '@/components/Icones'
import { dataNaLoja, inicioDoMesNaLoja, FUSO_LOJA } from '@/lib/data'
import { capitalizar } from '@/lib/texto'
import { plural } from '@/lib/plural'
import { rotuloMes, mesAnterior, mesSeguinte, ultimosMeses } from '@/lib/mes'
import { rotuloDaForma } from '@/lib/pagamentos'
import {
  listarVendasDoMes, listarVendasDoDia, estornarVenda,
  listarRecebimentosDoMes, listarRecebimentosDoDia,
  type VendaDoMes, type RecebimentoFiado,
} from '@/actions/vendas'
import { resumoDoMes } from '@/actions/relatorios'
import { formatarReal } from '@/lib/formatar'

function rotuloDia(dia: string, hoje: string): string {
  const data = new Date(`${dia}T12:00:00Z`)
  const numerico = data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO_LOJA })
  if (dia === hoje) {
    const semana = data.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: FUSO_LOJA }).replace('.', '')
    return `Hoje · ${semana}, ${numerico}`
  }
  const semanaLonga = data.toLocaleDateString('pt-BR', { weekday: 'long', timeZone: FUSO_LOJA })
  return `${capitalizar(semanaLonga)}, ${numerico}`
}

/**
 * A lista do dia mistura duas coisas desde 2026-09-14: venda e fiado recebido.
 *
 * As duas entram no total do mês pelo mesmo motivo — dinheiro que entrou — só
 * que por caminhos diferentes: a venda pelo que foi pago na hora, o
 * recebimento pelo que estava em aberto. Sem a segunda na lista, um dia em que
 * só chegou fiado apareceria vazio e os dias não somariam o total do mês.
 */
type LinhaDoDia =
  | { tipo: 'venda'; hora: string; venda: VendaDoMes }
  | { tipo: 'recebimento'; hora: string; recebimento: RecebimentoFiado }

/** Quanto esta linha soma no total do dia. */
function valorContabilizado(linha: LinhaDoDia): number {
  if (linha.tipo === 'recebimento') return linha.recebimento.valor
  // Estornada não conta, e a parte fiado ainda não é receita — ela entra no
  // dia em que o cliente pagar.
  if (linha.venda.status !== 'concluida') return 0
  return linha.venda.total - linha.venda.fiado
}

export default function PaginaDia() {
  const [mesIso, setMesIso] = useState(() => inicioDoMesNaLoja())
  const mesAtual = inicioDoMesNaLoja()
  const isMesAtual = mesIso === mesAtual
  const hoje = dataNaLoja()

  const fetcherVendas = async () => {
    if (isMesAtual) {
      const lista = await listarVendasDoDia()
      return lista.map(v => ({ ...v, dia: hoje }))
    }
    return listarVendasDoMes(mesIso)
  }

  const { data: vendas = [], isLoading: carregandoVendas, error: erroVendas } = useSWR(
    isMesAtual ? chaves.diaVendasHoje() : chaves.diaVendasDoMes(mesIso),
    fetcherVendas
  )

  // Fiado recebido é dinheiro que entrou num dia que pode não ter tido venda
  // nenhuma. Sem buscar isso, a soma dos dias não fecharia com o total do mês.
  const fetcherRecebimentos = async () => {
    if (isMesAtual) {
      const lista = await listarRecebimentosDoDia()
      return lista.map(r => ({ ...r, dia: hoje }))
    }
    return listarRecebimentosDoMes(mesIso)
  }

  const { data: recebimentos = [], isLoading: carregandoRecebimentos, error: erroRecebimentos } = useSWR(
    isMesAtual ? chaves.diaRecebimentosHoje() : chaves.diaRecebimentosDoMes(mesIso),
    fetcherRecebimentos
  )

  const { data: resumo, isLoading: carregandoResumo, error: erroResumo } = useSWR(
    chaves.painelResumo(mesIso),
    () => resumoDoMes(mesIso)
  )

  const receitaLiquida = resumo?.receitaLiquida ?? 0
  const pecas = resumo?.pecas ?? 0
  const carregando = carregandoVendas || carregandoRecebimentos || carregandoResumo
  const erroCarregamento = erroVendas ?? erroRecebimentos ?? erroResumo

  const [vendaAberta, setVendaAberta] = useState<VendaDoMes | null>(null)
  const [estornando, setEstornando] = useState(false)
  const [erroEstorno, setErroEstorno] = useState<string | null>(null)
  const [modalMesAberto, setModalMesAberto] = useState(false)

  useEffect(() => {
    function aoReiniciar() {
      setVendaAberta(null)
      setErroEstorno(null)
      setModalMesAberto(false)
    }
    window.addEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
    return () => window.removeEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
  }, [])

  // Do mes atual para tras: e a ordem em que a lista aparece no seletor.
  const mesesParaEscolher = useMemo(() => ultimosMeses(mesAtual, 12).reverse(), [mesAtual])

  const grupos = useMemo(() => {
    const porDia = new Map<string, LinhaDoDia[]>()
    const empilhar = (dia: string, linha: LinhaDoDia) => {
      const lista = porDia.get(dia) ?? []
      lista.push(linha)
      porDia.set(dia, lista)
    }

    for (const v of vendas) empilhar(v.dia, { tipo: 'venda', hora: v.hora, venda: v })
    for (const r of recebimentos) empilhar(r.dia, { tipo: 'recebimento', hora: r.hora, recebimento: r })

    // As duas consultas já vêm ordenadas, mas intercalá-las desfaz a ordem —
    // por isso a ordenação explícita aqui, e não confiança no order do select.
    for (const lista of porDia.values()) lista.sort((a, b) => b.hora.localeCompare(a.hora))
    return [...porDia.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [vendas, recebimentos])

  const diasComVenda = useMemo(
    () => new Set(vendas.filter((v) => v.status === 'concluida').map((v) => v.dia)).size,
    [vendas],
  )

  async function confirmarEstorno() {
    if (!vendaAberta) return
    setErroEstorno(null)
    setEstornando(true)
    const resultado = await estornarVenda(vendaAberta.id)
    setEstornando(false)
    if (resultado.erro) {
      setErroEstorno(resultado.erro)
      return
    }
    const tinhaFiado = vendaAberta.formasPagamento.includes('fiado')
    invalidarVendas()
    if (tinhaFiado) invalidarFiado()
    setVendaAberta(null)
  }

  if (vendaAberta) {
    return (
      <div className="tela-app">
        <Topo
          titulo={`Venda das ${vendaAberta.hora}`}
          aoVoltar={() => { setVendaAberta(null); setErroEstorno(null) }}
        />
        <div className="corpo">
          <div className="cartao lista">
            {vendaAberta.itens.map((item, i) => (
              <div className="linha" key={i}>
                <div className="info">
                  <div className="nome">{item}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="total">
            <span className="rotulo">Formas de pagamento</span>
            <span className="num">{vendaAberta.formasPagamento.map((f) => rotuloDaForma(f)).join(' + ')}</span>
          </div>
          {vendaAberta.desconto > 0 && (
            <div className="total desconto">
              <span>Desconto</span>
              <span className="num">− R$ {formatarReal(vendaAberta.desconto)}</span>
            </div>
          )}
          <div className="total grande">
            <span className="rotulo">Total</span>
            <span className="num">R$ {formatarReal(vendaAberta.total)}</span>
          </div>

          {vendaAberta.status !== 'concluida' ? (
            <Aviso tom="atencao">Esta venda já foi estornada.</Aviso>
          ) : (
            <>
              {erroEstorno && <AvisoErro mensagem={erroEstorno} />}
              <button className="botao erro" disabled={estornando} onClick={confirmarEstorno}>
                {estornando ? 'Estornando…' : 'Estornar venda'}
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="tela-app">
      <Topo
        titulo="Vendas"
        classeDireita="flex items-center gap-2"
        direita={
          <>
            <button
              className="voltar circulo"
              onClick={() => setMesIso(mesAnterior(mesIso))}
              aria-label="Mês anterior"
            >
              <IconeSetaEsquerda width={16} height={16} />
            </button>
            <button
              onClick={() => setModalMesAberto(true)}
              className="bg-transparent border-none text-txt [font:inherit] cursor-pointer px-0.5 py-0"
            >
              {rotuloMes(mesIso)}
            </button>
            <button
              className="voltar circulo"
              style={{ opacity: mesIso === mesAtual ? 0.3 : 1 }}
              disabled={mesIso === mesAtual}
              onClick={() => setMesIso(mesSeguinte(mesIso))}
              aria-label="Próximo mês"
            >
              <IconeSetaDireita width={16} height={16} />
            </button>
          </>
        }
      />

      {modalMesAberto && (
        <div className="sobreposicao" onClick={() => setModalMesAberto(false)}>
          <div className="folha" onClick={(e) => e.stopPropagation()}>
            <h4>Escolher mês</h4>
            {mesesParaEscolher.map((m) => (
              <button
                key={m}
                className="linha-clicavel"
                onClick={() => { setMesIso(m); setModalMesAberto(false) }}
              >
                <div className="info">
                  <div className="nome" style={{ color: m === mesIso ? 'var(--ouro)' : undefined }}>
                    {rotuloMes(m)}{m === mesAtual ? ' · atual' : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="corpo comdoca">
        {!erroCarregamento && (
          <div className="heroi">
            <span className="rot">Vendido no mês</span>
            <span className="cifra">R$ {formatarReal(receitaLiquida)}</span>
            <div className="apoio">
              {plural(pecas, 'peça')} · {plural(diasComVenda, 'dia')} com venda
            </div>
          </div>
        )}

        <EstadoDados erro={erroCarregamento} carregando={carregando}>
        {grupos.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nenhuma venda neste mês</div>
          </div>
        ) : (
          <div className="cartao lista">
            {grupos.map(([dia, linhas]) => {
              const soma = linhas.reduce((acc, l) => acc + valorContabilizado(l), 0)
              return (
                <div key={dia}>
                  <div className="diadia">
                    <span>{rotuloDia(dia, hoje)}</span>
                    <span className="soma">R$ {formatarReal(soma)}</span>
                  </div>
                  {linhas.map((linha) => {
                    if (linha.tipo === 'recebimento') {
                      const r = linha.recebimento
                      return (
                        <div key={`recebimento-${r.id}`} className="linha">
                          <div className="info">
                            <div className="nome">{r.hora} · Recebeu fiado</div>
                            <div className="sub">{r.cliente} · {rotuloDaForma(r.forma)}</div>
                          </div>
                          <div className="valor abate">{formatarReal(r.valor)}</div>
                        </div>
                      )
                    }

                    const venda = linha.venda
                    const estornada = venda.status !== 'concluida'
                    return (
                      <button key={venda.id} className="linha-clicavel" style={estornada ? { opacity: 0.5 } : undefined} onClick={() => setVendaAberta(venda)}>
                        <div className="info">
                          <div className="nome">
                            {/* Venda de graça não tem forma nenhuma: o separador
                                fixo deixava a linha como "11:02 ·", com um ponto
                                solto no fim. */}
                            {venda.hora}
                            {venda.formasPagamento.length > 0
                              ? ` · ${venda.formasPagamento.map((f) => rotuloDaForma(f)).join(' + ')}`
                              : ' · De graça'}
                            {estornada && (
                              <>
                                {' '}
                                <span className="chip perigo">estornada</span>
                              </>
                            )}
                          </div>
                          <div className="sub">{venda.itens.join(', ')}</div>
                        </div>
                        <div className="valor" style={estornada ? { textDecoration: 'line-through' } : undefined}>
                          {formatarReal(venda.total)}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
        </EstadoDados>
      </div>
      <Doca />
    </div>
  )
}
