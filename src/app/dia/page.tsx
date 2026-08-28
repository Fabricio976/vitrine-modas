'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarVendas, invalidarFiado } from '@/lib/cache/invalidar'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { IconeSetaEsquerda, IconeSetaDireita } from '@/components/Icones'
import { dataNaLoja, inicioDoMesNaLoja, FUSO_LOJA } from '@/lib/data'
import { rotuloMes, mesAnterior, mesSeguinte } from '@/lib/mes'
import { ROTULO_FORMA } from '@/lib/pagamentos'
import { listarVendasDoMes, listarVendasDoDia, estornarVenda, type VendaDoMes } from '@/actions/vendas'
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
  return `${semanaLonga.charAt(0).toUpperCase()}${semanaLonga.slice(1)}, ${numerico}`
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

  const { data: resumo, isLoading: carregandoResumo, error: erroResumo } = useSWR(
    chaves.painelResumo(mesIso),
    () => resumoDoMes(mesIso)
  )

  const receitaLiquida = resumo?.receitaLiquida ?? 0
  const pecas = resumo?.pecas ?? 0
  const carregando = carregandoVendas || carregandoResumo
  const erroCarregamento = erroVendas ?? erroResumo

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

  const mesesParaEscolher = useMemo(() => {
    const lista: string[] = []
    let cursor = mesAtual
    for (let i = 0; i < 12; i++) {
      lista.push(cursor)
      cursor = mesAnterior(cursor)
    }
    return lista
  }, [mesAtual])

  const grupos = useMemo(() => {
    const porDia = new Map<string, VendaDoMes[]>()
    for (const v of vendas) {
      const lista = porDia.get(v.dia) ?? []
      lista.push(v)
      porDia.set(v.dia, lista)
    }
    return [...porDia.entries()]
  }, [vendas])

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
        <div className="topo">
          <button className="voltar" onClick={() => { setVendaAberta(null); setErroEstorno(null) }}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Venda das {vendaAberta.hora}</span>
        </div>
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
            <span className="num">{vendaAberta.formasPagamento.map((f) => ROTULO_FORMA[f as keyof typeof ROTULO_FORMA] ?? f).join(' + ')}</span>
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
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>Esta venda já foi estornada.</span>
            </div>
          ) : (
            <>
              {erroEstorno && (
                <div className="aviso erro">
                  <span className="icone">!</span>
                  <span>{erroEstorno}</span>
                </div>
              )}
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
      <div className="topo">
        <span className="titulo">Vendas</span>
        <span className="direita" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="voltar circulo"
            onClick={() => setMesIso(mesAnterior(mesIso))}
            aria-label="Mês anterior"
          >
            <IconeSetaEsquerda width={16} height={16} />
          </button>
          <button
            onClick={() => setModalMesAberto(true)}
            style={{ background: 'none', border: 'none', color: 'var(--txt)', font: 'inherit', cursor: 'pointer', padding: '0 2px' }}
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
        </span>
      </div>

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
              {pecas} peça{pecas === 1 ? '' : 's'} · {diasComVenda} dia{diasComVenda === 1 ? '' : 's'} com venda
            </div>
          </div>
        )}

        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando ? (
          <Carregando />
        ) : grupos.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nenhuma venda neste mês</div>
          </div>
        ) : (
          <div className="cartao lista">
            {grupos.map(([dia, doDia]) => {
              const soma = doDia.filter((v) => v.status === 'concluida').reduce((acc, v) => acc + v.total, 0)
              return (
                <div key={dia}>
                  <div className="diadia">
                    <span>{rotuloDia(dia, hoje)}</span>
                    <span className="soma">R$ {formatarReal(soma)}</span>
                  </div>
                  {doDia.map((venda) => {
                    const estornada = venda.status !== 'concluida'
                    return (
                      <button key={venda.id} className="linha-clicavel" style={estornada ? { opacity: 0.5 } : undefined} onClick={() => setVendaAberta(venda)}>
                        <div className="info">
                          <div className="nome">
                            {venda.hora} · {venda.formasPagamento.map((f) => ROTULO_FORMA[f as keyof typeof ROTULO_FORMA] ?? f).join(' + ')}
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
      </div>
      <Doca />
    </div>
  )
}
