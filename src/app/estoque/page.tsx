'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque } from '@/lib/cache/invalidar'

import Link from 'next/link'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { IconeLupa, IconeSetaEsquerda, IconeSetaDireita } from '@/components/Icones'
import { normalizar } from '@/lib/texto'
import { calcularPrecoVenda, type Arredondamento } from '@/lib/preco'
import { TAMANHOS_LETRA, tipoUsaTamanhoLivre, tipoNaoTemTamanho, compararTamanhos } from '@/lib/tamanhos'
import {
  listarEstoque, ajustarSaldo, entradaManual, lerConfiguracoes, type LinhaEstoque,
} from '@/actions/estoque'
import { listarMarcas, listarTipos, criarMarca, acharOuCriarTipo, type Marca, type TipoPeca } from '@/actions/catalogo'
import { formatarReal } from '@/lib/formatar'

function chipClasse(saldo: number): string {
  if (saldo === 0) return 'perigo'
  if (saldo === 1) return 'atencao'
  return 'ouro'
}

type Passo = { nome: 'lista' } | { nome: 'ajustar'; item: LinhaEstoque } | { nome: 'lancar' }

export default function PaginaEstoque() {
  const { data: itens = [], isLoading: carregandoItens, error: erroItens } = useSWR(chaves.estoqueLista(), () => listarEstoque({ incluirZerados: true }))
  const { data: marcas = [], error: erroMarcas } = useSWR(chaves.catalogoMarcas(), listarMarcas)
  const { data: tipos = [], error: erroTipos } = useSWR(chaves.catalogoTipos(), listarTipos)
  const { data: configuracoes = { margemPadrao: 120, arredondamento: 'centavo_90' as const }, error: erroConfig } = useSWR(chaves.catalogoConfig(), lerConfiguracoes)
  const carregando = carregandoItens
  const erroCarregamento = erroItens ?? erroMarcas ?? erroTipos ?? erroConfig
  const [passo, setPasso] = useState<Passo>({ nome: 'lista' })
  const [busca, setBusca] = useState('')
  const [marcasRecolhidas, setMarcasRecolhidas] = useState<Set<string>>(new Set())

  function alternarMarca(marca: string) {
    setMarcasRecolhidas((atual) => {
      const novo = new Set(atual)
      if (novo.has(marca)) novo.delete(marca)
      else novo.add(marca)
      return novo
    })
  }

  useEffect(() => {
    function aoReiniciar() {
      setPasso({ nome: 'lista' })
    }
    window.addEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
    return () => window.removeEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
  }, [])

  const totalPecas = useMemo(() => itens.reduce((acc, i) => acc + i.saldo, 0), [itens])
  const pendentes = useMemo(() => itens.filter((i) => i.pendenteTamanho && i.saldo > 0), [itens])

  const filtrados = useMemo(() => {
    const termo = normalizar(busca)
    if (!termo) return itens
    return itens.filter((i) => normalizar(`${i.marca} ${i.tipo} ${i.tamanho ?? ''}`).includes(termo))
  }, [itens, busca])

  const gruposPorMarca = useMemo(() => {
    const porMarca = new Map<string, LinhaEstoque[]>()
    for (const item of filtrados) {
      const lista = porMarca.get(item.marca) ?? []
      lista.push(item)
      porMarca.set(item.marca, lista)
    }
    for (const lista of porMarca.values()) {
      lista.sort((a, b) => compararTamanhos(a.tamanho, b.tamanho))
    }
    return [...porMarca.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  }, [filtrados])

  if (erroCarregamento) {
    return (
      <div className="tela-app">
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <AvisoErro mensagem={erroCarregamento.message} />
        </div>
      </div>
    )
  }

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <Carregando />
        </div>
      </div>
    )
  }

  // ===================== C3 — lançar mercadoria =====================
  if (passo.nome === 'lancar') {
    return (
      <TelaLancarMercadoria
        marcas={marcas}
        tipos={tipos}
        configuracoes={configuracoes}
        onMarcaCriada={() => invalidarCatalogo()}
        onTipoCriado={() => invalidarCatalogo()}
        onVoltar={async () => {
          setPasso({ nome: 'lista' })
        }}
      />
    )
  }

  // ===================== C2 — ajustar saldo =====================
  if (passo.nome === 'ajustar') {
    return (
      <TelaAjustarSaldo
        item={passo.item}
        onVoltar={() => setPasso({ nome: 'lista' })}
        onSalvo={async () => {
          setPasso({ nome: 'lista' })
        }}
      />
    )
  }

  // ===================== C1 — lista =====================
  return (
    <div className="tela-app">
      <div className="topo">
        <span className="titulo">Estoque</span>
        <span className="direita">
          {totalPecas} peça{totalPecas === 1 ? '' : 's'}
        </span>
      </div>
      <div className="corpo comdoca">
        {pendentes.length > 0 && (
          <Link href="/estoque/pendentes" className="aviso atencao" style={{ textDecoration: 'none' }}>
            <span className="icone">!</span>
            <span>
              <strong>
                {pendentes.length} {pendentes.length === 1 ? 'item' : 'itens'} sem tamanho definido
              </strong>
              Vieram em grade sortida. Toque para distribuir.
            </span>
          </Link>
        )}
        <div className="dupla">
          <Link href="/estoque/nota" className="botao vazado">
            Nota fiscal
          </Link>
          <button className="botao" onClick={() => setPasso({ nome: 'lancar' })}>
            + Registrar peça
          </button>
        </div>
        <div className="campo" style={{ position: 'relative' }}>
          <input
            className="entrada"
            style={{ paddingLeft: 40 }}
            placeholder="Buscar marca ou peça"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <span
            className="glifo"
            style={{ position: 'absolute', left: 13, top: 12, width: 17, height: 17, color: 'var(--txt3)' }}
          >
            <IconeLupa width={17} height={17} />
          </span>
        </div>

        {filtrados.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nada encontrado</div>
          </div>
        ) : (
          <div className="cartao lista">
            {gruposPorMarca.map(([marca, doMarca]) => {
              const totalMarca = doMarca.reduce((acc, i) => acc + i.saldo, 0)
              const recolhida = marcasRecolhidas.has(marca)
              return (
                <div key={marca}>
                  <button type="button" className="diadia" onClick={() => alternarMarca(marca)}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <IconeSetaDireita
                        width={10}
                        height={10}
                        style={{ transform: recolhida ? 'none' : 'rotate(90deg)', transition: 'transform .15s', flexShrink: 0 }}
                      />
                      {marca}
                    </span>
                    <span className="soma">{totalMarca} peça{totalMarca === 1 ? '' : 's'}</span>
                  </button>
                  {!recolhida && doMarca.map((item) => (
                    <button key={item.id} className="linha-clicavel" onClick={() => setPasso({ nome: 'ajustar', item })}>
                      <div className="info">
                        <div className="nome">
                          {item.tipo} {item.pendenteTamanho ? <span style={{ color: 'var(--aten)' }}>sem tamanho</span> : item.tamanho}
                        </div>
                        <div className="sub">R$ {formatarReal(item.preco)}</div>
                      </div>
                      <span className={`chip ${chipClasse(item.saldo)}`}>{item.saldo}</span>
                    </button>
                  ))}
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

function TelaAjustarSaldo({
  item,
  onVoltar,
  onSalvo,
}: {
  item: LinhaEstoque
  onVoltar: () => void
  onSalvo: () => void
}) {
  const [novoSaldo, setNovoSaldo] = useState(String(item.saldo))
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const numero = Number(novoSaldo.replace(',', '.'))
  const diferenca = Number.isFinite(numero) ? numero - item.saldo : 0

  async function salvar() {
    setErro(null)
    if (!Number.isInteger(numero) || numero < 0) {
      setErro('Informe uma quantidade inteira, maior ou igual a zero.')
      return
    }
    if (motivo.trim().length < 3) {
      setErro('Descreva o motivo do ajuste.')
      return
    }
    setEnviando(true)
    const resultado = await ajustarSaldo(item.id, numero, motivo)
    setEnviando(false)
    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }
    onSalvo()
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Corrigir saldo</span>
      </div>
      <div className="corpo">
        <div className="cartao">
          <div style={{ fontSize: 16.5, fontWeight: 700, letterSpacing: '-.01em' }}>
            {item.tipo} {item.marca} {item.tamanho ?? 'sem tamanho'}
          </div>
          <div style={{ color: 'var(--txt3)', fontSize: 13.5, marginTop: 2 }}>
            R$ {formatarReal(item.preco)} · sistema diz {item.saldo} peça{item.saldo === 1 ? '' : 's'}
          </div>
        </div>
        <div className="campo">
          <label>Quantas tem de verdade na arara?</label>
          <input
            className="entrada"
            type="number"
            min={0}
            step={1}
            value={novoSaldo}
            onChange={(e) => setNovoSaldo(e.target.value)}
          />
        </div>
        <div className="campo">
          <label>Por que está diferente? (obrigatório)</label>
          <input
            className="entrada"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Contagem física"
          />
        </div>
        {diferenca !== 0 && (
          <div className="aviso atencao">
            <span className="icone">!</span>
            <span>
              Vai registrar{' '}
              <strong style={{ display: 'inline' }}>
                {diferenca > 0 ? 'entrada' : 'saída'} de {Math.abs(diferenca)} peça{Math.abs(diferenca) === 1 ? '' : 's'}
              </strong>{' '}
              no histórico, com o motivo e a hora.
            </span>
          </div>
        )}
        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}
        <button className="botao" disabled={enviando} onClick={salvar}>
          {enviando ? 'Salvando…' : 'Salvar correção'}
        </button>
      </div>
    </div>
  )
}

type Lancamento = { marca: string; tipo: string; tamanho: string | null; quantidade: number; preco: number }

function TelaLancarMercadoria({
  marcas,
  tipos,
  configuracoes,
  onMarcaCriada,
  onTipoCriado,
  onVoltar,
}: {
  marcas: Marca[]
  tipos: TipoPeca[]
  configuracoes: { margemPadrao: number; arredondamento: Arredondamento }
  onMarcaCriada: () => void
  onTipoCriado: () => void
  onVoltar: () => void
}) {
  const [marcaTexto, setMarcaTexto] = useState('')
  const [tipoTexto, setTipoTexto] = useState('')
  const [tamanho, setTamanho] = useState('')
  const [quantidade, setQuantidade] = useState('')
  const [custo, setCusto] = useState('')
  const [preco, setPreco] = useState('')
  const [sugestaoMarca, setSugestaoMarca] = useState<Marca | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [lancadas, setLancadas] = useState<Lancamento[]>([])

  function sugerirPreco() {
    const custoNum = Number(custo.replace(',', '.'))
    if (!custoNum) return
    const sugerido = calcularPrecoVenda(custoNum, configuracoes.margemPadrao, configuracoes.arredondamento)
    setPreco(sugerido.toFixed(2).replace('.', ','))
  }

  async function tentarLancar(opts?: { forcarNovaMarca?: boolean; sugestaoEscolhida?: Marca }) {
    setErro(null)
    const quantidadeNum = Number(quantidade.replace(',', '.'))
    const precoNum = Number(preco.replace(',', '.'))
    const custoNum = Number(custo.replace(',', '.'))

    if (!marcaTexto.trim() || !tipoTexto.trim()) {
      setErro('Informe marca e tipo de peça.')
      return
    }
    if (!Number.isInteger(quantidadeNum) || quantidadeNum <= 0) {
      setErro('Quantidade deve ser um número inteiro maior que zero.')
      return
    }
    if (!precoNum || precoNum <= 0) {
      setErro('Informe o preço de venda.')
      return
    }

    setEnviando(true)

    let marcaId: string | undefined
    let nomeMarcaResolvida = marcaTexto.trim()

    if (opts?.sugestaoEscolhida) {
      marcaId = opts.sugestaoEscolhida.id
      nomeMarcaResolvida = opts.sugestaoEscolhida.nome
    } else {
      const existente = marcas.find((m) => normalizar(m.nome) === normalizar(marcaTexto))
      if (existente) {
        marcaId = existente.id
        nomeMarcaResolvida = existente.nome
      }
    }

    if (!marcaId) {
      const respMarca = await criarMarca(marcaTexto.trim(), opts?.forcarNovaMarca ?? false)
      if (respMarca.erro) {
        setEnviando(false)
        setErro(respMarca.erro)
        return
      }
      if (respMarca.sugestao) {
        setEnviando(false)
        setSugestaoMarca(respMarca.sugestao)
        return
      }
      marcaId = respMarca.marca!.id
      nomeMarcaResolvida = respMarca.marca!.nome
      onMarcaCriada()
    }

    setSugestaoMarca(null)

    const respTipo = await acharOuCriarTipo(tipoTexto.trim())
    if (respTipo.erro || !respTipo.tipo) {
      setEnviando(false)
      setErro(respTipo.erro ?? 'Não foi possível cadastrar o tipo de peça.')
      return
    }
    if (!tipos.some((t) => t.id === respTipo.tipo!.id)) onTipoCriado()

    const respEntrada = await entradaManual({
      marcaId,
      tipoId: respTipo.tipo.id,
      tamanho: tipoNaoTemTamanho(tipoTexto) ? 'UNICO' : tamanho.trim() || null,
      preco: precoNum,
      quantidade: quantidadeNum,
      custo: custoNum || undefined,
      tipoMovimento: 'entrada_manual',
    })
    setEnviando(false)

    if (respEntrada.erro) {
      setErro(respEntrada.erro)
      return
    }

    invalidarEstoque()

    setLancadas((atual) => [
      ...atual,
      { marca: nomeMarcaResolvida, tipo: respTipo.tipo!.nome, tamanho: tamanho.trim() || null, quantidade: quantidadeNum, preco: precoNum },
    ])
    setTamanho('')
    setQuantidade('')
    setCusto('')
    setPreco('')
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Registrar mercadoria</span>
      </div>
      <div className="corpo">
        <div className="campo">
          <label>Marca</label>
          <input
            className="entrada"
            list="lista-marcas"
            value={marcaTexto}
            onChange={(e) => {
              setMarcaTexto(e.target.value)
              setSugestaoMarca(null)
            }}
            placeholder="Marca"
          />
          <datalist id="lista-marcas">
            {marcas.map((m) => (
              <option key={m.id} value={m.nome} />
            ))}
          </datalist>
        </div>
        <div className="campo">
          <label>Tipo de peça</label>
          <input
            className="entrada"
            list="lista-tipos"
            value={tipoTexto}
            onChange={(e) => setTipoTexto(e.target.value)}
            placeholder="Camiseta"
          />
          <datalist id="lista-tipos">
            {tipos.map((t) => (
              <option key={t.id} value={t.nome} />
            ))}
          </datalist>
        </div>

        {sugestaoMarca && (
          <div className="aviso atencao">
            <span className="icone">!</span>
            <span>
              Já existe uma marca parecida: <strong style={{ display: 'inline' }}>{sugestaoMarca.nome}</strong>.
            </span>
          </div>
        )}
        {sugestaoMarca && (
          <div className="dupla">
            <button className="botao vazado menor" disabled={enviando} onClick={() => tentarLancar({ sugestaoEscolhida: sugestaoMarca })}>
              Usar &ldquo;{sugestaoMarca.nome}&rdquo;
            </button>
            <button className="botao vazado menor" disabled={enviando} onClick={() => tentarLancar({ forcarNovaMarca: true })}>
              Não, é outra marca
            </button>
          </div>
        )}

        <div className="dupla">
          <div className="campo">
            <label>Tamanho</label>
            {tipoNaoTemTamanho(tipoTexto) ? (
              <input className="entrada" value="Único" disabled />
            ) : !tipoTexto.trim() || tipoUsaTamanhoLivre(tipoTexto) ? (
              <input className="entrada" value={tamanho} onChange={(e) => setTamanho(e.target.value)} placeholder="Tamanho" />
            ) : (
              <select className="entrada" value={tamanho} onChange={(e) => setTamanho(e.target.value)}>
                <option value="">Escolha…</option>
                {TAMANHOS_LETRA.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
          </div>
          <div className="campo">
            <label>Quantidade</label>
            <input
              className="entrada"
              type="number"
              min={1}
              step={1}
              value={quantidade}
              onChange={(e) => setQuantidade(e.target.value)}
            />
          </div>
        </div>
        <div className="dupla">
          <div className="campo">
            <label>Custo (opcional)</label>
            <input
              className="entrada"
              type="number"
              min={0}
              step="0.01"
              value={custo}
              onChange={(e) => setCusto(e.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="campo">
            <label>Preço de venda</label>
            <input
              className="entrada"
              type="number"
              min={0}
              step="0.01"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              placeholder="0,00"
            />
          </div>
        </div>
        <button className="botao vazado menor" onClick={sugerirPreco} disabled={!custo}>
          Sugerir preço · margem {configuracoes.margemPadrao}%
        </button>

        {lancadas.length > 0 && (
          <div className="cartao ouro">
            <h4 style={{ color: 'var(--ouro)' }}>Registradas agora</h4>
            <div style={{ fontSize: 13.5, color: 'var(--ouro-claro)', fontWeight: 500, lineHeight: 1.7 }}>
              {lancadas.map((l, i) => (
                <div key={i}>
                  {l.tipo} {l.marca} {l.tamanho ?? 'sem tam.'} · {l.quantidade} · R$ {formatarReal(l.preco)}
                </div>
              ))}
            </div>
          </div>
        )}

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        <button className="botao" disabled={enviando} onClick={() => tentarLancar()}>
          {enviando ? 'Registrando…' : 'Registrar e continuar'}
        </button>
      </div>
    </div>
  )
}
