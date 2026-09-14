'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque } from '@/lib/cache/invalidar'

import Link from 'next/link'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { EstadoDados } from '@/components/EstadoDados'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { Topo } from '@/components/Topo'
import { IconeLupa, IconeSetaDireita, IconeCodigoBarras } from '@/components/Icones'
import { LeitorCodigo } from '@/components/LeitorCodigo'
import { CampoComSugestoes } from '@/components/CampoComSugestoes'
import { CampoTamanho } from '@/components/CampoTamanho'
import { SugestaoMarca } from '@/components/SugestaoMarca'
import { ConfirmacaoDestrutiva } from '@/components/ConfirmacaoDestrutiva'
import { Contador } from '@/components/Contador'
import { TelaPeca } from './TelaPeca'
import { resolverCodigo, aprenderVinculo } from '@/lib/offline/sincronizar'
import { normalizar } from '@/lib/texto'
import { plural } from '@/lib/plural'
import { acharColisao } from '@/lib/estoque/colisao'
import { agruparEmPecas, type Peca } from '@/lib/estoque/agrupar-pecas'
import { resolverMarca, resolverTipo } from '@/lib/estoque/resolver-cadastro'
import { tipoNaoTemTamanho } from '@/lib/tamanhos'
import {
  listarEstoque, ajustarSaldo, entradaManual,
  editarItemEstoque, excluirItemEstoque, type LinhaEstoque,
} from '@/actions/estoque'
import { listarMarcas, listarTipos, type Marca, type TipoPeca } from '@/actions/catalogo'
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

  if (erroCarregamento || carregando) {
    return (
      <div className="tela-app">
        <div className="corpo justify-center">
          <EstadoDados erro={erroCarregamento} carregando={carregando}>{null}</EstadoDados>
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
      <Topo titulo="Estoque" direita={plural(totalPecas, 'peça')} />
      <div className="corpo comdoca">
        {pendentes.length > 0 && (
          <Link href="/estoque/pendentes" className="aviso atencao no-underline">
            <span className="icone">!</span>
            <span>
              <strong>{plural(pendentes.length, 'item', 'itens')} sem tamanho definido</strong>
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
                    <span className="soma">{plural(totalMarca, 'peça')}</span>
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

    const marca = await resolverMarca(marcaTexto, marcas, {
      forcarNova: opts?.forcarNovaMarca,
      escolhida: opts?.sugestaoEscolhida,
    })
    if (marca.estado !== 'ok') {
      setSalvandoCadastro(false)
      if (marca.estado === 'sugestao') setSugestaoMarca(marca.sugestao)
      else setErroCadastro(marca.erro)
      return
    }
    if (marca.criada) onMarcaCriada()
    const marcaId = marca.marca.id

    setSugestaoMarca(null)

    const tipo = await resolverTipo(tipoTexto, tipos)
    if (tipo.estado === 'erro') {
      setSalvandoCadastro(false)
      setErroCadastro(tipo.erro)
      return
    }
    if (tipo.criado) onTipoCriado()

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
      tipoId: tipo.tipo.id,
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
      <Topo titulo="Editar peça" aoVoltar={onVoltar} />
      <div className="corpo">
        <div className="cartao">
          <div className="text-[16.5px] font-bold tracking-[-0.01em]">
            {item.tipo} {item.marca} {item.tamanho ?? 'sem tamanho'}
          </div>
          <div className="text-txt3 text-[13.5px] mt-0.5">
            R$ {formatarReal(item.preco)} · sistema diz {plural(item.saldo, 'peça')}
          </div>
        </div>

        <div className="cartao flex flex-col gap-2.5">
          <h4>Quantidade em estoque</h4>
          <div className="campo">
            <label>Quantas tem de verdade na arara?</label>
            <Contador valor={novoSaldo} minimo={0} onMudar={setNovoSaldo} />
          </div>
          {erroSaldo && <AvisoErro mensagem={erroSaldo} />}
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

          <SugestaoMarca
            sugestao={sugestaoMarca}
            ocupado={salvandoCadastro}
            aoUsar={(m) => salvarCadastro({ sugestaoEscolhida: m })}
            aoCriarNova={() => salvarCadastro({ forcarNovaMarca: true })}
          />

          <div className="dupla">
            <CampoTamanho tipo={tipoTexto} valor={tamanho} onChange={setTamanho} />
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

          {erroCadastro && <AvisoErro mensagem={erroCadastro} />}

          {colisao && (
            <ConfirmacaoDestrutiva
              tom="atencao"
              rotuloConfirmar="Juntar"
              rotuloEmAndamento="Juntando…"
              emAndamento={salvandoCadastro}
              aoConfirmar={() => salvarCadastro({ confirmouFusao: true })}
              aoCancelar={() => setColisao(null)}
            >
              Já existe <strong className="inline">{colisao.tipo} {colisao.tamanho}</strong> a R$ {formatarReal(colisao.preco)}
              {' '}com {plural(colisao.saldo, 'peça')}. Juntar as duas? Ficam {colisao.saldo + item.saldo}.
            </ConfirmacaoDestrutiva>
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
            <ConfirmacaoDestrutiva
              rotuloConfirmar="Confirmar exclusão"
              rotuloEmAndamento="Excluindo…"
              emAndamento={excluindo}
              aoConfirmar={excluir}
              aoCancelar={() => setConfirmandoExclusao(false)}
            >
              A peça <strong className="inline">{item.tipo} {item.marca} {item.tamanho ?? 'sem tamanho'}</strong> some do
              cadastro{item.saldo > 0 ? `, e o saldo de ${plural(item.saldo, 'peça')} é zerado` : ''}.
              Isso não tem desfazer.
            </ConfirmacaoDestrutiva>
          )}
          {erroExclusao && <AvisoErro mensagem={erroExclusao} />}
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

    const marca = await resolverMarca(marcaTexto, marcas, {
      forcarNova: opts?.forcarNovaMarca,
      escolhida: opts?.sugestaoEscolhida,
    })
    if (marca.estado !== 'ok') {
      setEnviando(false)
      if (marca.estado === 'sugestao') setSugestaoMarca(marca.sugestao)
      else setErro(marca.erro)
      return
    }
    if (marca.criada) onMarcaCriada()

    setSugestaoMarca(null)

    const tipo = await resolverTipo(tipoTexto, tipos)
    if (tipo.estado === 'erro') {
      setEnviando(false)
      setErro(tipo.erro)
      return
    }
    if (tipo.criado) onTipoCriado()

    const respEntrada = await entradaManual({
      marcaId: marca.marca.id,
      tipoId: tipo.tipo.id,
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

  const campoTamanho = <CampoTamanho tipo={tipoTexto} valor={tamanho} onChange={setTamanho} />

  return (
    <div className="tela-app">
      <Topo titulo="Registrar mercadoria" aoVoltar={onVoltar} />
      <div className="corpo">
        {codigoPendente && (
          <Aviso tom="ouro">Código novo, 1 peça. Preencha os dados e eu memorizo para a próxima.</Aviso>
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

        <SugestaoMarca
          sugestao={sugestaoMarca}
          ocupado={enviando}
          aoUsar={(m) => tentarLancar({ sugestaoEscolhida: m })}
          aoCriarNova={() => tentarLancar({ forcarNovaMarca: true })}
        />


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

        {erro && <AvisoErro mensagem={erro} />}

        <button className="botao" disabled={enviando} onClick={() => tentarLancar()}>
          {enviando ? 'Registrando…' : 'Registrar'}
        </button>
      </div>
    </div>
  )
}
