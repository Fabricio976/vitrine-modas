'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque } from '@/lib/cache/invalidar'

import Link from 'next/link'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { IconeLupa, IconeSetaEsquerda, IconeSetaDireita, IconeCodigoBarras } from '@/components/Icones'
import { LeitorCodigo } from '@/components/LeitorCodigo'
import { CampoComSugestoes } from '@/components/CampoComSugestoes'
import { Contador } from '@/components/Contador'
import { TelaPeca } from './TelaPeca'
import { resolverCodigo, aprenderVinculo } from '@/lib/offline/sincronizar'
import { normalizar } from '@/lib/texto'
import { acharColisao } from '@/lib/estoque/colisao'
import { agruparEmPecas, type Peca } from '@/lib/estoque/agrupar-pecas'
import { TAMANHOS_LETRA, tipoUsaTamanhoLivre, tipoNaoTemTamanho } from '@/lib/tamanhos'
import {
  listarEstoque, ajustarSaldo, entradaManual,
  editarItemEstoque, excluirItemEstoque, type LinhaEstoque,
} from '@/actions/estoque'
import { listarMarcas, listarTipos, criarMarca, acharOuCriarTipo, type Marca, type TipoPeca } from '@/actions/catalogo'
import { formatarReal } from '@/lib/formatar'

function chipClasse(saldo: number): string {
  if (saldo === 0) return 'perigo'
  if (saldo === 1) return 'atencao'
  return 'ouro'
}

type Passo =
  | { nome: 'lista' }
  | { nome: 'ajustar'; item: LinhaEstoque }
  | { nome: 'peca'; peca: Peca }
  | { nome: 'lancar' }
  | { nome: 'bipando' }

export default function PaginaEstoque() {
  const { data: itens = [], isLoading: carregandoItens, error: erroItens } = useSWR(chaves.estoqueLista(), () => listarEstoque())
  const { data: marcas = [], error: erroMarcas } = useSWR(chaves.catalogoMarcas(), listarMarcas)
  const { data: tipos = [], error: erroTipos } = useSWR(chaves.catalogoTipos(), listarTipos)
  const carregando = carregandoItens
  const erroCarregamento = erroItens ?? erroMarcas ?? erroTipos
  const [passo, setPasso] = useState<Passo>({ nome: 'lista' })
  const [busca, setBusca] = useState('')
  const [marcasExpandidas, setMarcasExpandidas] = useState<Set<string>>(new Set())
  const [codigoPendente, setCodigoPendente] = useState<string | null>(null)

  async function aoLerCodigo(codigo: string) {
    const linha = await resolverCodigo(codigo)

    if (linha) {
      // Peca ja conhecida: leva direto para o ajuste de saldo dela, que e o
      // que se quer fazer com uma peca que ja existe no estoque.
      const item = itens.find((i) => i.id === linha.id)
      if (item) { setPasso({ nome: 'ajustar', item }); return }
    }

    // Desconhecida: cadastro manual de sempre, segurando o codigo.
    setCodigoPendente(codigo)
    setPasso({ nome: 'lancar' })
  }

  function alternarMarca(marca: string) {
    setMarcasExpandidas((atual) => {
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
    return itens.filter((i) =>
      normalizar(`${i.marca} ${i.tipo} ${i.modelo ?? ''} ${i.tamanho ?? ''} ${i.codigos.join(' ')}`).includes(termo),
    )
  }, [itens, busca])

  const gruposPorMarca = useMemo(() => {
    const porMarca = new Map<string, Peca[]>()
    for (const peca of agruparEmPecas(filtrados)) {
      const lista = porMarca.get(peca.marca) ?? []
      lista.push(peca)
      porMarca.set(peca.marca, lista)
    }
    return [...porMarca.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  }, [filtrados])

  if (erroCarregamento) {
    return (
      <div className="tela-app">
        <div className="corpo justify-center">
          <AvisoErro mensagem={erroCarregamento.message} />
        </div>
      </div>
    )
  }

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo justify-center">
          <Carregando />
        </div>
      </div>
    )
  }

  // ===================== leitor de código de barras =====================
  if (passo.nome === 'bipando') {
    return <LeitorCodigo onLido={aoLerCodigo} onFechar={() => setPasso({ nome: 'lista' })} />
  }

  // ===================== C3 — lançar mercadoria =====================
  if (passo.nome === 'lancar') {
    return (
      <TelaLancarMercadoria
        marcas={marcas}
        tipos={tipos}
        codigoPendente={codigoPendente}
        onVinculado={() => setCodigoPendente(null)}
        onMarcaCriada={() => invalidarCatalogo()}
        onTipoCriado={() => invalidarCatalogo()}
        onVoltar={async () => {
          // Um codigo pendente que nao virou vinculo aqui nao pode sobreviver
          // e grudar, sem querer, no proximo lancamento manual desta tela.
          setCodigoPendente(null)
          setPasso({ nome: 'lista' })
        }}
        onSalvo={() => setPasso({ nome: 'lista' })}
      />
    )
  }

  // ===================== C2 — ajustar saldo =====================
  if (passo.nome === 'ajustar') {
    return (
      <TelaEditarPeca
        item={passo.item}
        marcas={marcas}
        tipos={tipos}
        itens={itens}
        onVoltar={() => setPasso({ nome: 'lista' })}
        onSalvo={() => setPasso({ nome: 'lista' })}
        onMarcaCriada={() => invalidarCatalogo()}
        onTipoCriado={() => invalidarCatalogo()}
      />
    )
  }

  // ===================== C2b — a peça (tamanhos agrupados) =====================
  if (passo.nome === 'peca') {
    return (
      <TelaPeca
        peca={passo.peca}
        marcas={marcas}
        tipos={tipos}
        itens={itens}
        onVoltar={() => setPasso({ nome: 'lista' })}
        onSalvo={() => setPasso({ nome: 'lista' })}
        onAbrirTamanho={(item) => setPasso({ nome: 'ajustar', item })}
        onMarcaCriada={() => invalidarCatalogo()}
        onTipoCriado={() => invalidarCatalogo()}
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
          <Link href="/estoque/pendentes" className="aviso atencao no-underline">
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
        <button className="botao vazado" onClick={() => setPasso({ nome: 'bipando' })}>
          <IconeCodigoBarras width={17} height={17} /> Cadastrar pelo código na etiqueta
        </button>
        <div className="campo relative">
          <input
            className="entrada pl-10"
            placeholder="Buscar marca ou peça"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <span
            className="glifo absolute left-[13px] top-1/2 -translate-y-1/2 w-[17px] h-[17px] text-txt3"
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
              const recolhida = busca.trim() ? false : !marcasExpandidas.has(marca)
              return (
                <div key={marca}>
                  <button type="button" className="diadia" onClick={() => alternarMarca(marca)}>
                    <span className="flex items-center gap-1.5">
                      <IconeSetaDireita
                        width={10}
                        height={10}
                        style={{ transform: recolhida ? 'none' : 'rotate(90deg)', transition: 'transform .15s', flexShrink: 0 }}
                      />
                      {marca}
                    </span>
                    <span className="soma">{totalMarca} peça{totalMarca === 1 ? '' : 's'}</span>
                  </button>
                  {!recolhida && doMarca.map((peca) => (
                    <button key={peca.chave} className="linha-clicavel" onClick={() => setPasso({ nome: 'peca', peca })}>
                      <div className="info">
                        <div className="nome flex items-center gap-1.5 flex-wrap">
                          <span>{peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''}</span>
                          {peca.itens.map((item) => (
                            item.pendenteTamanho
                              ? <span key={item.id} className="badge-tamanho atencao">sem tamanho</span>
                              : <span key={item.id} className={`badge-tamanho${item.saldo === 1 ? ' atencao' : ''}`}>{item.tamanho}</span>
                          ))}
                        </div>
                        <div className="sub">R$ {formatarReal(peca.preco)}</div>
                      </div>
                      <span className={`chip ${chipClasse(peca.saldo)}`}>{peca.saldo}</span>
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

function TelaEditarPeca({
  item,
  marcas,
  tipos,
  itens,
  onVoltar,
  onSalvo,
  onMarcaCriada,
  onTipoCriado,
}: {
  item: LinhaEstoque
  marcas: Marca[]
  tipos: TipoPeca[]
  itens: LinhaEstoque[]
  onVoltar: () => void
  onSalvo: () => void
  onMarcaCriada: () => void
  onTipoCriado: () => void
}) {
  // ===== bloco 1: corrigir cadastro (marca/tipo/tamanho/preço) =====
  const [marcaTexto, setMarcaTexto] = useState(item.marca)
  const [tipoTexto, setTipoTexto] = useState(item.tipo)
  const [tamanho, setTamanho] = useState(item.tamanho ?? '')
  const [preco, setPreco] = useState(item.preco.toFixed(2))
  const [sugestaoMarca, setSugestaoMarca] = useState<Marca | null>(null)
  const [erroCadastro, setErroCadastro] = useState<string | null>(null)
  const [salvandoCadastro, setSalvandoCadastro] = useState(false)
  const [colisao, setColisao] = useState<LinhaEstoque | null>(null)

  async function salvarCadastro(opts?: {
    forcarNovaMarca?: boolean
    sugestaoEscolhida?: Marca
    confirmouFusao?: boolean
  }) {
    setErroCadastro(null)
    const precoNum = Number(preco.replace(',', '.'))

    if (!marcaTexto.trim() || !tipoTexto.trim()) {
      setErroCadastro('Informe marca e tipo de peça.')
      return
    }
    if (!precoNum || precoNum <= 0) {
      setErroCadastro('Informe o preço de venda.')
      return
    }

    setSalvandoCadastro(true)

    let marcaId: string | undefined

    if (opts?.sugestaoEscolhida) {
      marcaId = opts.sugestaoEscolhida.id
    } else {
      const existente = marcas.find((m) => normalizar(m.nome) === normalizar(marcaTexto))
      if (existente) marcaId = existente.id
    }

    if (!marcaId) {
      const respMarca = await criarMarca(marcaTexto.trim(), opts?.forcarNovaMarca ?? false)
      if (respMarca.erro) {
        setSalvandoCadastro(false)
        setErroCadastro(respMarca.erro)
        return
      }
      if (respMarca.sugestao) {
        setSalvandoCadastro(false)
        setSugestaoMarca(respMarca.sugestao)
        return
      }
      marcaId = respMarca.marca!.id
      onMarcaCriada()
    }

    setSugestaoMarca(null)

    const respTipo = await acharOuCriarTipo(tipoTexto.trim())
    if (respTipo.erro || !respTipo.tipo) {
      setSalvandoCadastro(false)
      setErroCadastro(respTipo.erro ?? 'Não foi possível cadastrar o tipo de peça.')
      return
    }
    if (!tipos.some((t) => t.id === respTipo.tipo!.id)) onTipoCriado()

    const tamanhoFinal = tipoNaoTemTamanho(tipoTexto) ? 'UNICO' : tamanho.trim() || null

    // Fundir é irreversível, então avisa enquanto dá para ver a colisão. O
    // banco funde de qualquer jeito (editar_item_estoque) — recusar ali
    // recriaria o beco sem saída que esta task está consertando.
    if (!opts?.confirmouFusao) {
      const outra = acharColisao(itens, {
        marcaId, tipo: tipoTexto.trim(), tamanho: tamanhoFinal, preco: precoNum, ignorarId: item.id,
      })
      if (outra) { setSalvandoCadastro(false); setColisao(outra); return }
    }
    setColisao(null)

    const resultado = await editarItemEstoque({
      itemId: item.id,
      marcaId,
      tipoId: respTipo.tipo.id,
      tamanho: tamanhoFinal,
      preco: precoNum,
    })
    setSalvandoCadastro(false)

    if (resultado.erro) {
      setErroCadastro(resultado.erro)
      return
    }

    invalidarEstoque()
    onSalvo()
  }

  // ===== bloco 2: quantidade em estoque =====
  const [novoSaldo, setNovoSaldo] = useState(item.saldo)
  const [erroSaldo, setErroSaldo] = useState<string | null>(null)
  const [salvandoSaldo, setSalvandoSaldo] = useState(false)

  async function salvarSaldo() {
    setErroSaldo(null)
    setSalvandoSaldo(true)
    const resultado = await ajustarSaldo(item.id, novoSaldo, 'Correção de saldo')
    setSalvandoSaldo(false)
    if (resultado.erro) {
      setErroSaldo(resultado.erro)
      return
    }
    invalidarEstoque()
    onSalvo()
  }

  // ===== bloco 3: excluir peça =====
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [erroExclusao, setErroExclusao] = useState<string | null>(null)

  async function excluir() {
    setErroExclusao(null)
    setExcluindo(true)
    const resultado = await excluirItemEstoque(item.id)
    setExcluindo(false)
    if (resultado.erro) {
      setErroExclusao(resultado.erro)
      return
    }
    invalidarEstoque()
    onSalvo()
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Editar peça</span>
      </div>
      <div className="corpo">
        <div className="cartao">
          <div className="text-[16.5px] font-bold tracking-[-0.01em]">
            {item.tipo} {item.marca} {item.tamanho ?? 'sem tamanho'}
          </div>
          <div className="text-txt3 text-[13.5px] mt-0.5">
            R$ {formatarReal(item.preco)} · sistema diz {item.saldo} peça{item.saldo === 1 ? '' : 's'}
          </div>
        </div>

        <div className="cartao flex flex-col gap-2.5">
          <h4>Quantidade em estoque</h4>
          <div className="campo">
            <label>Quantas tem de verdade na arara?</label>
            <Contador valor={novoSaldo} minimo={0} onMudar={setNovoSaldo} />
          </div>
          {erroSaldo && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erroSaldo}</span>
            </div>
          )}
          <button className="botao" disabled={salvandoSaldo} onClick={salvarSaldo}>
            {salvandoSaldo ? 'Salvando…' : 'Salvar correção de saldo'}
          </button>
        </div>

        <div className="cartao flex flex-col gap-2.5">
          <h4>Corrigir cadastro</h4>
          <CampoComSugestoes
            label="Marca"
            value={marcaTexto}
            onChange={(v) => {
              setMarcaTexto(v)
              setSugestaoMarca(null)
            }}
            opcoes={marcas.map((m) => m.nome)}
            placeholder="Marca"
          />
          <CampoComSugestoes
            label="Tipo de peça"
            value={tipoTexto}
            onChange={setTipoTexto}
            opcoes={tipos.map((t) => t.nome)}
            placeholder="Camiseta"
          />

          {sugestaoMarca && (
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>
                Já existe uma marca parecida: <strong className="inline">{sugestaoMarca.nome}</strong>.
              </span>
            </div>
          )}
          {sugestaoMarca && (
            <div className="dupla">
              <button
                className="botao vazado menor"
                disabled={salvandoCadastro}
                onClick={() => salvarCadastro({ sugestaoEscolhida: sugestaoMarca })}
              >
                Usar &ldquo;{sugestaoMarca.nome}&rdquo;
              </button>
              <button
                className="botao vazado menor"
                disabled={salvandoCadastro}
                onClick={() => salvarCadastro({ forcarNovaMarca: true })}
              >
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

          {erroCadastro && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erroCadastro}</span>
            </div>
          )}

          {colisao && (
            <div className="aviso atencao flex-col gap-[9px]">
              <span>
                Já existe <strong className="inline">{colisao.tipo} {colisao.tamanho}</strong> a R$ {formatarReal(colisao.preco)}
                {' '}com {colisao.saldo} peça{colisao.saldo === 1 ? '' : 's'}. Juntar as duas? Ficam {colisao.saldo + item.saldo}.
              </span>
              <div className="flex gap-[9px]">
                <button className="botao menor flex-1" onClick={() => salvarCadastro({ confirmouFusao: true })}>Juntar</button>
                <button className="botao vazado menor flex-1" onClick={() => setColisao(null)}>Cancelar</button>
              </div>
            </div>
          )}

          <button className="botao" disabled={salvandoCadastro} onClick={() => salvarCadastro()}>
            {salvandoCadastro ? 'Salvando…' : 'Salvar alterações'}
          </button>
        </div>

        <div className="cartao flex flex-col gap-2.5">
          {!confirmandoExclusao ? (
            <button className="botao erro" onClick={() => setConfirmandoExclusao(true)}>
              Excluir peça
            </button>
          ) : (
            <div className="aviso erro flex-col gap-[9px]">
              <span>
                A peça <strong className="inline">{item.tipo} {item.marca} {item.tamanho ?? 'sem tamanho'}</strong> some do
                cadastro{item.saldo > 0 ? `, e o saldo de ${item.saldo} peça${item.saldo === 1 ? '' : 's'} é zerado` : ''}.
                Isso não tem desfazer.
              </span>
              <div className="flex gap-[9px]">
                <button className="botao menor flex-1" disabled={excluindo} onClick={excluir}>
                  {excluindo ? 'Excluindo…' : 'Confirmar exclusão'}
                </button>
                <button className="botao vazado menor flex-1" disabled={excluindo} onClick={() => setConfirmandoExclusao(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {erroExclusao && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erroExclusao}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function TelaLancarMercadoria({
  marcas,
  tipos,
  codigoPendente,
  onVinculado,
  onMarcaCriada,
  onTipoCriado,
  onVoltar,
  onSalvo,
}: {
  marcas: Marca[]
  tipos: TipoPeca[]
  codigoPendente: string | null
  onVinculado: () => void
  onMarcaCriada: () => void
  onTipoCriado: () => void
  onVoltar: () => void
  onSalvo: () => void
}) {
  const [marcaTexto, setMarcaTexto] = useState('')
  const [tipoTexto, setTipoTexto] = useState('')
  const [tamanho, setTamanho] = useState('')
  const [quantidade, setQuantidade] = useState(1)
  const [custo, setCusto] = useState('')
  const [preco, setPreco] = useState('')
  const [sugestaoMarca, setSugestaoMarca] = useState<Marca | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function tentarLancar(opts?: { forcarNovaMarca?: boolean; sugestaoEscolhida?: Marca }) {
    setErro(null)
    // Peca vinda de bipe ja e uma unidade especifica escaneada — nao pede
    // quantidade, cada bipe novo e um lancamento novo.
    const quantidadeNum = codigoPendente ? 1 : quantidade
    const precoNum = Number(preco.replace(',', '.'))
    const custoNum = Number(custo.replace(',', '.'))

    if (!marcaTexto.trim() || !tipoTexto.trim()) {
      setErro('Informe marca e tipo de peça.')
      return
    }
    if (!precoNum || precoNum <= 0) {
      setErro('Informe o preço de venda.')
      return
    }

    setEnviando(true)

    let marcaId: string | undefined

    if (opts?.sugestaoEscolhida) {
      marcaId = opts.sugestaoEscolhida.id
    } else {
      const existente = marcas.find((m) => normalizar(m.nome) === normalizar(marcaTexto))
      if (existente) {
        marcaId = existente.id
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

    if (codigoPendente && respEntrada.itemId) {
      // Efeito, nao passo: confirmar o lancamento confirma a entrada E ensina
      // o codigo, no mesmo toque. Ninguem e perguntado "memorizar este codigo?".
      void aprenderVinculo(codigoPendente, respEntrada.itemId)
      onVinculado()
    }

    invalidarEstoque()
    onSalvo()
  }

  const campoTamanho = (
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
  )

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Registrar mercadoria</span>
      </div>
      <div className="corpo">
        {codigoPendente && (
          <div className="aviso ouro">
            <span className="icone">i</span>
            <span>Código novo, 1 peça. Preencha os dados e eu memorizo para a próxima.</span>
          </div>
        )}
        <CampoComSugestoes
          label="Marca"
          value={marcaTexto}
          onChange={(v) => {
            setMarcaTexto(v)
            setSugestaoMarca(null)
          }}
          opcoes={marcas.map((m) => m.nome)}
          placeholder="Marca"
        />
        <CampoComSugestoes
          label="Tipo de peça"
          value={tipoTexto}
          onChange={setTipoTexto}
          opcoes={tipos.map((t) => t.nome)}
          placeholder="Camiseta"
        />

        {sugestaoMarca && (
          <div className="aviso atencao">
            <span className="icone">!</span>
            <span>
              Já existe uma marca parecida: <strong className="inline">{sugestaoMarca.nome}</strong>.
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

        {codigoPendente ? (
          campoTamanho
        ) : (
          <div className="dupla">
            {campoTamanho}
            <div className="campo">
              <label>Quantidade</label>
              <Contador valor={quantidade} minimo={1} onMudar={setQuantidade} />
            </div>
          </div>
        )}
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

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        <button className="botao" disabled={enviando} onClick={() => tentarLancar()}>
          {enviando ? 'Registrando…' : 'Registrar'}
        </button>
      </div>
    </div>
  )
}
