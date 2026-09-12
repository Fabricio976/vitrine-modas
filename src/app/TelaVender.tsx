'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { Doca, EVENTO_REINICIAR_SECAO } from '@/components/Doca'
import { Carregando } from '@/components/Carregando'
import { IconeCheck, IconeSetaEsquerda, IconeLixeira, IconeLupa, IconeCodigoBarras } from '@/components/Icones'
import { LeitorCodigo } from '@/components/LeitorCodigo'
import { CampoComSugestoes } from '@/components/CampoComSugestoes'
import { resolverCodigo, aprenderVinculo } from '@/lib/offline/sincronizar'
import { agruparEmPecas, type Peca } from '@/lib/estoque/agrupar-pecas'
import { normalizar } from '@/lib/texto'
import { validarRateio, type Pagamento, type FormaPagamento } from '@/lib/pagamentos'
import { reaisDePercentual, percentualDeReais, distribuirDesconto, distribuirAcrescimo } from '@/lib/desconto'
import { venderAgora, atualizarRetrato } from '@/lib/offline/sincronizar'
import { lerCatalogo, lerClientes, type LinhaCatalogo, type ClienteLocal } from '@/lib/offline/deposito'
import { criarCliente } from '@/actions/clientes'
import { entradaManual } from '@/actions/estoque'
import { criarMarca, acharOuCriarTipo } from '@/actions/catalogo'
import { formatarReal } from '@/lib/formatar'
import { formatarTelefone, DDD_PADRAO } from '@/lib/telefone'
import { useVoltarFisico } from '@/lib/useVoltarFisico'

type ItemCarrinho = {
  itemId: string
  marca: string
  tipo: string
  modelo: string | null
  tamanho: string | null
  preco: number
  quantidade: number
  desconto: number
}

type Passo =
  | { nome: 'marca' }
  | { nome: 'peca'; marca: string }
  | { nome: 'carrinho' }
  | { nome: 'pagamento' }
  | { nome: 'descontoPagamento'; forma: 'pix' | 'dinheiro' }
  | { nome: 'acrescimoCartao' }
  | { nome: 'escolherCliente' }
  | { nome: 'confirmado'; total: number; formas: string[] }
  | { nome: 'pecaAvulsa' }
  | { nome: 'bipando' }
  | { nome: 'confirmarBipe'; linha: LinhaCatalogo }

const FORMAS: { valor: FormaPagamento; rotulo: string }[] = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'cartao', rotulo: 'Cartão' },
  { valor: 'fiado', rotulo: 'Fiado' },
]

export function TelaVender() {
  const [catalogo, setCatalogo] = useState<LinhaCatalogo[]>([])
  const [clientes, setClientes] = useState<ClienteLocal[]>([])
  const [carregando, setCarregando] = useState(true)
  const [passo, setPasso] = useState<Passo>({ nome: 'marca' })
  // Peça aberta na lista de venda: os botões de tamanho aparecem dentro dela.
  const [pecaAberta, setPecaAberta] = useState<string | null>(null)
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([])
  const [descontoReais, setDescontoReais] = useState(0)
  const [acrescimoReais, setAcrescimoReais] = useState(0)
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [buscaCliente, setBuscaCliente] = useState('')
  const [buscaPeca, setBuscaPeca] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [codigoPendente, setCodigoPendente] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    async function carregar() {
      await atualizarRetrato()
      if (!vivo) return
      const [cat, cli] = await Promise.all([lerCatalogo(), lerClientes()])
      if (!vivo) return
      setCatalogo(cat)
      setClientes(cli)
      setCarregando(false)
    }
    carregar()
    return () => {
      vivo = false
    }
  }, [])

  useEffect(() => {
    function aoReiniciar() {
      // "Nova venda" tambem limpa carrinho/pagamentos: a venda ja foi
      // enviada, manter os itens visiveis venderia de novo o que ja saiu.
      // Nos demais passos, so volta a tela principal — o carrinho em
      // andamento continua ali para o funcionario retomar depois.
      if (passo.nome === 'confirmado') novaVenda()
      else setPasso({ nome: 'marca' })
    }
    window.addEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
    return () => window.removeEventListener(EVENTO_REINICIAR_SECAO, aoReiniciar)
  })

  useVoltarFisico(() => {
    switch (passo.nome) {
      case 'confirmado':
        novaVenda()
        return true
      case 'peca':
        setBuscaPeca('')
        setPecaAberta(null)
        setPasso({ nome: 'marca' })
        return true
      case 'carrinho':
        setPasso({ nome: 'marca' })
        return true
      case 'pagamento':
        setPasso({ nome: 'carrinho' })
        return true
      case 'descontoPagamento':
        setPasso({ nome: 'pagamento' })
        return true
      case 'acrescimoCartao':
        setPasso({ nome: 'pagamento' })
        return true
      case 'escolherCliente':
        setPasso({ nome: 'pagamento' })
        return true
      case 'pecaAvulsa':
        setPasso({ nome: 'marca' })
        return true
      case 'bipando':
      case 'confirmarBipe':
        setPasso({ nome: 'marca' })
        return true
      default:
        return false
    }
  })

  const marcasDisponiveis = useMemo(() => {
    const nomes = new Set(catalogo.filter((i) => i.saldo > 0).map((i) => i.marca))
    return [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [catalogo])

  const marcasCatalogo = useMemo(
    () => [...new Set(catalogo.map((i) => i.marca))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [catalogo],
  )
  const tiposCatalogo = useMemo(
    () => [...new Set(catalogo.map((i) => i.tipo))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [catalogo],
  )

  const subtotal = useMemo(
    () => carrinho.reduce((acc, i) => acc + i.preco * i.quantidade, 0),
    [carrinho],
  )
  const totalLiquido = Math.max(0, subtotal - descontoReais + acrescimoReais)

  /**
   * As peças da marca, agrupadas igual a /estoque: marca + tipo + preço, com
   * os tamanhos por dentro. Mesma função das duas telas de propósito — o que o
   * dono vê na arara e o que a atendente vê na venda têm que ser a mesma peça.
   */
  function pecasDaMarca(marca: string): Peca<LinhaCatalogo>[] {
    return agruparEmPecas(catalogo.filter((i) => i.marca === marca && i.saldo > 0))
  }

  async function aoLerCodigo(codigo: string) {
    const linha = await resolverCodigo(codigo)

    if (linha) {
      // Nunca soma direto: a peca aparece e a pessoa confirma. E isso que faz
      // um vinculo errado aparecer na proxima bipada em vez de sumir na venda.
      setCodigoPendente(null)
      setPasso({ nome: 'confirmarBipe', linha })
      return
    }

    // Codigo novo nao e erro e nao trava nada: cai na busca de sempre
    // carregando o codigo, e o vinculo nasce quando a peca for confirmada.
    setCodigoPendente(codigo)
    setPasso({ nome: 'marca' })
  }

  function adicionarAoCarrinho(linha: LinhaCatalogo) {
    if (codigoPendente) {
      // Efeito, nao passo: confirmar a peca confirma a venda E ensina o codigo,
      // no mesmo toque. Quem esta no balcao nao é perguntado nada.
      void aprenderVinculo(codigoPendente, linha.id)
      setCodigoPendente(null)
    }

    setCarrinho((atual) => {
      const existente = atual.find((i) => i.itemId === linha.id)
      if (existente) {
        return atual.map((i) => (i.itemId === linha.id ? { ...i, quantidade: i.quantidade + 1 } : i))
      }
      return [
        ...atual,
        {
          itemId: linha.id,
          marca: linha.marca,
          tipo: linha.tipo,
          modelo: linha.modelo,
          tamanho: linha.tamanho,
          preco: linha.preco,
          quantidade: 1,
          desconto: 0,
        },
      ]
    })
    setBuscaPeca('')
    setPasso({ nome: 'carrinho' })
  }

  function removerDoCarrinho(itemId: string) {
    setCarrinho((atual) =>
      atual.flatMap((i) => {
        if (i.itemId !== itemId) return [i]
        return i.quantidade > 1 ? [{ ...i, quantidade: i.quantidade - 1 }] : []
      }),
    )
  }

  function totalPago(lista: Pagamento[]) {
    return lista.reduce((acc, p) => acc + p.valor, 0)
  }

  function adicionarPagamento(forma: FormaPagamento, clienteId?: string) {
    const faltando = Math.max(0, Math.round((totalLiquido - totalPago(pagamentos)) * 100) / 100)
    if (faltando <= 0) return
    setPagamentos((atual) => [...atual, { forma, valor: faltando, clienteId }])
    setPasso({ nome: 'pagamento' })
  }

  async function confirmarVenda(pagamentosParaEnviar: Pagamento[] = pagamentos) {
    setErro(null)
    const rateio = validarRateio(totalLiquido, pagamentosParaEnviar)
    if (!rateio.ok) {
      setErro(rateio.erro)
      return
    }

    setEnviando(true)
    const itensParaAjuste = carrinho.map((i) => ({ itemId: i.itemId, preco: i.preco, quantidade: i.quantidade }))
    const itens = acrescimoReais > 0
      ? distribuirAcrescimo(itensParaAjuste, acrescimoReais)
      : distribuirDesconto(itensParaAjuste, descontoReais)
    const resultado = await venderAgora(itens, pagamentosParaEnviar)
    setEnviando(false)

    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }

    setPasso({ nome: 'confirmado', total: totalLiquido, formas: [...new Set(pagamentosParaEnviar.map((p) => p.forma))] })
  }

  function novaVenda() {
    setCarrinho([])
    setDescontoReais(0)
    setAcrescimoReais(0)
    setPagamentos([])
    setErro(null)
    setCodigoPendente(null)
    setPasso({ nome: 'marca' })
    // refaz o retrato: a venda ja baixou o saldo local, mas atualizar de novo
    // pega qualquer coisa que tenha mudado enquanto vendia.
    atualizarRetrato().then(async () => {
      const [cat, cli] = await Promise.all([lerCatalogo(), lerClientes()])
      setCatalogo(cat)
      setClientes(cli)
    })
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

  // ===================== B6 — confirmação =====================
  if (passo.nome === 'confirmado') {
    return (
      <div className="tela-app">
        <div className="topo">
          <div className="w-[27px] h-[27px] rounded-lg overflow-hidden">
            <Image src="/logo.png" alt="" width={27} height={27} className="object-cover" />
          </div>
          <span className="titulo">Vender</span>
        </div>
        <div className="corpo justify-center">
          <div className="miolo-vazio">
            <span className="glifo">
              <IconeCheck />
            </span>
            <div className="destaque">Venda registrada</div>
            <div>
              R$ {formatarReal(passo.total)} no {passo.formas.join(' + ')}
            </div>
          </div>
          <button className="botao" onClick={novaVenda}>
            Nova venda
          </button>
        </div>
      </div>
    )
  }

  // ===================== B7 — peça sem cadastro =====================
  if (passo.nome === 'pecaAvulsa') {
    return (
      <TelaPecaAvulsa
        marcas={marcasCatalogo}
        tipos={tiposCatalogo}
        onVoltar={() => setPasso({ nome: 'marca' })}
        onAdicionada={adicionarAoCarrinho}
      />
    )
  }

  // ===================== leitor de código de barras =====================
  if (passo.nome === 'bipando') {
    return <LeitorCodigo onLido={aoLerCodigo} onFechar={() => setPasso({ nome: 'marca' })} />
  }

  if (passo.nome === 'confirmarBipe') {
    const { linha } = passo
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'bipando' })}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">É esta peça?</span>
        </div>
        <div className="corpo justify-center">
          <div className="miolo-vazio">
            <div className="destaque flex items-center justify-center gap-1.5 flex-wrap">
              <span>{linha.marca} · {linha.tipo}{linha.modelo ? ` ${linha.modelo}` : ''}</span>
              {linha.tamanho && <span className="badge-tamanho">{linha.tamanho}</span>}
            </div>
            <div>R$ {formatarReal(linha.preco)} · {linha.saldo} em estoque</div>
          </div>
          <button className="botao" onClick={() => adicionarAoCarrinho(linha)}>
            Sim, adicionar
          </button>
          <button className="botao vazado" onClick={() => setPasso({ nome: 'bipando' })}>
            Não, bipar de novo
          </button>
          <button className="voltar self-center" onClick={() => setPasso({ nome: 'marca' })}>
            Buscar na lista
          </button>
        </div>
      </div>
    )
  }

  // ===================== B1 — marca =====================
  if (passo.nome === 'marca') {
    return (
      <div className="tela-app">
        <div className="topo">
          <div className="w-[27px] h-[27px] rounded-lg overflow-hidden">
            <Image src="/logo.png" alt="" width={27} height={27} className="object-cover" />
          </div>
          <span className="titulo">Vender</span>
          <span className="direita">
            {carrinho.length === 0 ? 'Carrinho vazio' : `${carrinho.length} peça${carrinho.length > 1 ? 's' : ''}`}
          </span>
        </div>
        <div className="corpo comdoca">
          <div className="passo">Qual marca?</div>
          {codigoPendente && (
            <p className="aviso ouro">
              <span className="icone">i</span>
              <span>Código novo. Escolha a peça e eu memorizo para a próxima.</span>
            </p>
          )}
          {marcasDisponiveis.length === 0 ? (
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>Nenhuma marca com peça em estoque. Lance mercadoria em Estoque primeiro.</span>
            </div>
          ) : (
            <div className="opcoes duas">
              {marcasDisponiveis.map((marca) => (
                <button key={marca} className="opcao centro" onClick={() => setPasso({ nome: 'peca', marca })}>
                  {marca}
                </button>
              ))}
            </div>
          )}
          {carrinho.length > 0 && (
            <button className="botao vazado menor" onClick={() => setPasso({ nome: 'carrinho' })}>
              Ver carrinho ({carrinho.length})
            </button>
          )}
        </div>
        <div className="ancora-flutuante">
          <button
            type="button"
            className="botao-flutuante"
            aria-label="Ler código da etiqueta"
            onClick={() => setPasso({ nome: 'bipando' })}
          >
            <IconeCodigoBarras width={24} height={24} />
          </button>
        </div>
        <Doca />
      </div>
    )
  }

  // ===================== B2 — peça =====================
  if (passo.nome === 'peca') {
    const todasAsPecas = pecasDaMarca(passo.marca)
    const termo = normalizar(buscaPeca)
    const pecas = termo
      ? todasAsPecas.filter(
          (peca) => normalizar(`${peca.tipo} ${peca.modelo ?? ''}`).includes(termo) || formatarReal(peca.preco).includes(termo),
        )
      : todasAsPecas

    return (
      <div className="tela-app">
        <div className="topo">
          <button
            className="voltar"
            onClick={() => {
              setBuscaPeca('')
              setPecaAberta(null)
              setPasso({ nome: 'marca' })
            }}
          >
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">{passo.marca}</span>
          <span className="direita">
            {carrinho.length === 0 ? 'Carrinho vazio' : `${carrinho.length} peça${carrinho.length === 1 ? '' : 's'}`}
          </span>
        </div>
        <div className="corpo comdoca">
          <div className="passo">Qual peça?</div>
          {todasAsPecas.length > 6 && (
            <div className="campo relative">
              <input
                className="entrada pl-10"
                placeholder="Buscar peça"
                value={buscaPeca}
                onChange={(e) => setBuscaPeca(e.target.value)}
              />
              <span
                className="glifo absolute left-[13px] top-1/2 -translate-y-1/2 w-[17px] h-[17px] text-txt3"
              >
                <IconeLupa width={17} height={17} />
              </span>
            </div>
          )}
          {pecas.length === 0 ? (
            <div className="miolo-vazio">
              <div className="destaque">Nada encontrado</div>
            </div>
          ) : (
            <div className="cartao lista">
              {/* Fragment, e nao um <div> por peca: a borda que separa as
                  linhas vem de `.linha-clicavel` com `:last-child` desligando a
                  ultima. Dentro de um wrapper proprio toda linha seria a
                  ultima, e a lista ficaria sem divisao nenhuma. */}
              {pecas.map((peca) => {
                const aberta = pecaAberta === peca.chave
                return (
                  <Fragment key={peca.chave}>
                    <button
                      className="linha-clicavel"
                      onClick={() => setPecaAberta(aberta ? null : peca.chave)}
                    >
                      <div className="info">
                        <div className="nome flex items-center gap-1.5 flex-wrap">
                          <span>{peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''}</span>
                          {peca.itens.map((item) => (
                            <span
                              key={item.id}
                              className={`badge-tamanho${item.saldo === 1 ? ' atencao' : ''}`}
                            >
                              {item.tamanho ?? 'sem tam.'}
                            </span>
                          ))}
                        </div>
                        <div className="sub preco">R$ {formatarReal(peca.preco)}</div>
                      </div>
                      <span className={`chip ${peca.saldo <= 1 ? 'atencao' : 'ouro'}`}>{peca.saldo}</span>
                    </button>

                    {/* Os tamanhos viram botões aqui mesmo: escolher um já joga
                        a peça no carrinho, sem uma tela a mais no meio. */}
                    {aberta && (
                      <div className="tamanhos-da-peca">
                        <div className="opcoes tres">
                          {peca.itens.map((item) => (
                            <button
                              key={item.id}
                              className="opcao"
                              onClick={() => {
                                setPecaAberta(null)
                                adicionarAoCarrinho(item)
                              }}
                            >
                              {item.tamanho ?? 'sem tam.'}
                              <span className="saldo">
                                {item.saldo} peça{item.saldo === 1 ? '' : 's'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </Fragment>
                )
              })}
            </div>
          )}
        </div>
        <Doca />
      </div>
    )
  }

  // ===================== B4 — carrinho =====================
  if (passo.nome === 'carrinho') {
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'marca' })}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Carrinho</span>
          <span className="direita">
            {carrinho.length} peça{carrinho.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="corpo">
          {carrinho.length === 0 ? (
            <div className="miolo-vazio">
              <div className="destaque">Carrinho vazio</div>
            </div>
          ) : (
            <div className="cartao lista">
              {carrinho.map((item) => (
                <div className="linha" key={item.itemId}>
                  <div className="info">
                    <div className="nome flex items-center gap-1.5 flex-wrap">
                      <span>{item.tipo}{item.modelo ? ` ${item.modelo}` : ''} {item.marca}</span>
                      {item.tamanho && <span className="badge-tamanho">{item.tamanho}</span>}
                    </div>
                    <div className="sub">
                      {item.quantidade} × R$ {formatarReal(item.preco)}
                    </div>
                  </div>
                  <div className="valor">{formatarReal(item.preco * item.quantidade)}</div>
                  <button
                    aria-label="Tirar do carrinho"
                    onClick={() => removerDoCarrinho(item.itemId)}
                    className="bg-transparent border-none text-txt3 cursor-pointer p-1 flex items-center"
                  >
                    <IconeLixeira width={17} height={17} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button className="botao vazado menor" onClick={() => setPasso({ nome: 'marca' })}>
            + Adicionar outra peça
          </button>

          <div className="heroi">
            <div className="total grande mt-2">
              <span className="rotulo">Total</span>
              <span className="num">R$ {formatarReal(subtotal)}</span>
            </div>
          </div>

          <button
            className="botao"
            disabled={carrinho.length === 0}
            onClick={() => {
              setDescontoReais(0)
              setAcrescimoReais(0)
              setPagamentos([])
              setPasso({ nome: 'pagamento' })
            }}
          >
            Ir para pagamento
          </button>
        </div>
      </div>
    )
  }

  // ===================== F2 — escolher cliente (fiado) =====================
  if (passo.nome === 'escolherCliente') {
    const filtrados = clientes.filter((c) => c.nome.toLowerCase().includes(buscaCliente.toLowerCase()))

    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'pagamento' })}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Quem está levando fiado?</span>
        </div>
        <div className="corpo">
          <input
            className="entrada"
            placeholder="Buscar pelo nome"
            value={buscaCliente}
            onChange={(e) => setBuscaCliente(e.target.value)}
          />
          <div className="cartao lista">
            {filtrados.map((c) => (
              <button
                key={c.id}
                className="linha-clicavel"
                onClick={() => {
                  adicionarPagamento('fiado', c.id)
                  setBuscaCliente('')
                }}
              >
                <div className="info">
                  <div className="nome">{c.nome}</div>
                  <div className="sub">{c.telefone ?? 'sem telefone'}</div>
                </div>
                <span className={`chip ${c.saldo > 0 ? 'atencao' : 'ok'}`}>
                  {c.saldo > 0 ? `deve ${formatarReal(c.saldo)}` : 'em dia'}
                </span>
              </button>
            ))}
          </div>

          <NovoClienteInline
            nomeInicial={buscaCliente}
            onCriado={(cliente) => {
              setClientes((atual) => [...atual, cliente])
              adicionarPagamento('fiado', cliente.id)
              setBuscaCliente('')
            }}
          />
        </div>
      </div>
    )
  }

  // ===================== B4b — desconto (só Pix e Dinheiro) =====================
  if (passo.nome === 'descontoPagamento') {
    const rotuloForma = FORMAS.find((f) => f.valor === passo.forma)?.rotulo ?? ''
    const percentual = totalLiquido >= 0 ? percentualDeReais(subtotal, descontoReais) : 0

    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'pagamento' })}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Desconto no {rotuloForma}</span>
        </div>
        <div className="corpo">
          <div className="cartao">
            <h4>Desconto</h4>
            <div className="dupla">
              <div className="campo">
                <label>Em reais</label>
                <input
                  className="entrada"
                  type="number"
                  min={0}
                  step="0.01"
                  value={descontoReais === 0 ? '' : descontoReais}
                  placeholder="0,00"
                  onChange={(e) => setDescontoReais(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="campo">
                <label>Em %</label>
                <input
                  className="entrada espelho"
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  value={percentual === 0 ? '' : percentual}
                  placeholder="0"
                  onChange={(e) => setDescontoReais(reaisDePercentual(subtotal, Math.max(0, Number(e.target.value) || 0)))}
                />
              </div>
            </div>
          </div>

          <div className="heroi">
            <div className="total">
              <span className="rotulo">Subtotal</span>
              <span className="num">R$ {formatarReal(subtotal)}</span>
            </div>
            {descontoReais > 0 && (
              <div className="total desconto mt-1">
                <span>Desconto</span>
                <span className="num">− R$ {formatarReal(descontoReais)}</span>
              </div>
            )}
            <div className="total grande mt-2">
              <span className="rotulo">Total</span>
              <span className="num">R$ {formatarReal(totalLiquido)}</span>
            </div>
          </div>

          <button className="botao" onClick={() => adicionarPagamento(passo.forma)}>
            Confirmar {rotuloForma}
          </button>
        </div>
      </div>
    )
  }

  // ===================== B4c — acréscimo (juros do cartão) =====================
  if (passo.nome === 'acrescimoCartao') {
    const percentual = totalLiquido >= 0 ? percentualDeReais(subtotal, acrescimoReais, true) : 0

    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'pagamento' })}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Juros do cartão</span>
        </div>
        <div className="corpo">
          <div className="cartao">
            <h4>Acréscimo</h4>
            <div className="dupla">
              <div className="campo">
                <label>Em reais</label>
                <input
                  className="entrada"
                  type="number"
                  min={0}
                  step="0.01"
                  value={acrescimoReais === 0 ? '' : acrescimoReais}
                  placeholder="0,00"
                  onChange={(e) => setAcrescimoReais(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="campo">
                <label>Em %</label>
                <input
                  className="entrada espelho"
                  type="number"
                  min={0}
                  step="0.1"
                  value={percentual === 0 ? '' : percentual}
                  placeholder="0"
                  onChange={(e) => setAcrescimoReais(reaisDePercentual(subtotal, Math.max(0, Number(e.target.value) || 0), true))}
                />
              </div>
            </div>
          </div>

          <div className="heroi">
            <div className="total">
              <span className="rotulo">Subtotal</span>
              <span className="num">R$ {formatarReal(subtotal)}</span>
            </div>
            {acrescimoReais > 0 && (
              <div className="total mt-1">
                <span>Acréscimo</span>
                <span className="num">+ R$ {formatarReal(acrescimoReais)}</span>
              </div>
            )}
            <div className="total grande mt-2">
              <span className="rotulo">Total</span>
              <span className="num">R$ {formatarReal(totalLiquido)}</span>
            </div>
          </div>

          <button className="botao" onClick={() => adicionarPagamento('cartao')}>
            Confirmar Cartão
          </button>
        </div>
      </div>
    )
  }

  // ===================== B5/F1 — pagamento =====================
  const pago = totalPago(pagamentos)
  const falta = Math.round((totalLiquido - pago) * 100) / 100

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => setPasso({ nome: 'carrinho' })}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Pagamento</span>
      </div>
      <div className="corpo">
        <div className="heroi">
          <span className="rot">Total da venda</span>
          <span className="cifra">R$ {formatarReal(totalLiquido)}</span>
        </div>

        {pagamentos.length > 0 && (
          <div className="cartao lista">
            {pagamentos.map((p, i) => (
              <div className="linha" key={i}>
                <div className="info">
                  <div className="nome">
                    {FORMAS.find((f) => f.valor === p.forma)?.rotulo}
                    {p.forma === 'fiado' && (
                      <>
                        {' '}
                        <span className="chip atencao">a receber</span>
                      </>
                    )}
                  </div>
                  {p.forma === 'fiado' && (
                    <div className="sub">{clientes.find((c) => c.id === p.clienteId)?.nome ?? ''}</div>
                  )}
                </div>
                <div className="valor">{formatarReal(p.valor)}</div>
              </div>
            ))}
          </div>
        )}

        {falta > 0 && (
          <>
            <div className="passo">Como foi pago (falta R$ {formatarReal(falta)})</div>
            <div className="opcoes">
              {FORMAS.map((f) => (
                <button
                  key={f.valor}
                  className="opcao centro"
                  onClick={() => {
                    if (f.valor === 'fiado') {
                      setDescontoReais(0)
                      setAcrescimoReais(0)
                      setPasso({ nome: 'escolherCliente' })
                    } else if (f.valor === 'pix' || f.valor === 'dinheiro') {
                      setAcrescimoReais(0)
                      setPasso({ nome: 'descontoPagamento', forma: f.valor })
                    } else {
                      setDescontoReais(0)
                      setPasso({ nome: 'acrescimoCartao' })
                    }
                  }}
                >
                  {f.rotulo}
                </button>
              ))}
            </div>
          </>
        )}

        {falta === 0 && pago > 0 && (
          <div className="aviso ok">
            <span className="icone">
              <IconeCheck />
            </span>
            <span>
              Fechado: <strong className="inline">R$ {formatarReal(pago)}</strong>
            </span>
          </div>
        )}

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        {falta === 0 && (
          <button className="botao" disabled={enviando} onClick={() => confirmarVenda()}>
            {enviando ? 'Enviando…' : 'Confirmar venda'}
          </button>
        )}
      </div>
    </div>
  )
}

function NovoClienteInline({
  nomeInicial,
  onCriado,
}: {
  nomeInicial: string
  onCriado: (c: ClienteLocal) => void
}) {
  const [nome, setNome] = useState(nomeInicial)
  const [telefone, setTelefone] = useState(() => formatarTelefone(DDD_PADRAO))
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  // So o DDD pre-preenchido nao conta como telefone informado — sem isso um
  // cadastro sem telefone salvaria "(83)" em vez de nulo.
  const telefoneInformado = telefone.replace(/\D/g, '').length > 2 ? telefone.trim() : ''

  async function cadastrar() {
    setErro(null)
    setEnviando(true)
    const resultado = await criarCliente(nome, telefoneInformado)
    setEnviando(false)
    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }
    if (resultado.clienteId) {
      onCriado({ id: resultado.clienteId, nome: nome.trim(), telefone: telefoneInformado || null, saldo: 0 })
    }
  }

  return (
    <>
      <div className="passo">Não achou? Cadastre</div>
      <div className="dupla">
        <div className="campo">
          <label>Nome</label>
          <input className="entrada" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome completo" />
        </div>
        <div className="campo">
          <label>Telefone</label>
          <input
            className="entrada"
            type="tel"
            inputMode="numeric"
            value={telefone}
            onChange={(e) => setTelefone(formatarTelefone(e.target.value))}
            placeholder="(83) 9····-····"
          />
        </div>
      </div>
      {erro && (
        <div className="aviso erro">
          <span className="icone">!</span>
          <span>{erro}</span>
        </div>
      )}
      <button className="botao vazado" disabled={enviando || nome.trim().length < 2} onClick={cadastrar}>
        {enviando ? 'Cadastrando…' : '+ Cadastrar e continuar'}
      </button>
      <p className="text-xs text-txt3 m-0">Precisa de internet para cadastrar uma pessoa nova.</p>
    </>
  )
}

function TelaPecaAvulsa({
  marcas,
  tipos,
  onVoltar,
  onAdicionada,
}: {
  marcas: string[]
  tipos: string[]
  onVoltar: () => void
  onAdicionada: (linha: LinhaCatalogo) => void
}) {
  const [marca, setMarca] = useState('')
  const [tipo, setTipo] = useState('')
  const [tamanho, setTamanho] = useState('')
  const [preco, setPreco] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function cadastrarEVender() {
    setErro(null)
    const precoNum = Number(preco.replace(',', '.'))
    if (!marca.trim() || !tipo.trim() || !precoNum) {
      setErro('Preencha marca, tipo e preço.')
      return
    }

    setEnviando(true)

    // Precisa de internet: cria marca/tipo/item de verdade no banco, não so
    // no retrato local. Sem etapa de conferir parecidos (diferente da tela de
    // estoque) porque aqui e um atalho rapido de balcao, com cliente esperando.
    const respMarca = await criarMarca(marca, true)
    if (respMarca.erro || !respMarca.marca) {
      setEnviando(false)
      setErro(respMarca.erro ?? 'Não foi possível cadastrar a marca.')
      return
    }

    const respTipo = await acharOuCriarTipo(tipo)
    if (respTipo.erro || !respTipo.tipo) {
      setEnviando(false)
      setErro(respTipo.erro ?? 'Não foi possível cadastrar o tipo.')
      return
    }

    const respEntrada = await entradaManual({
      marcaId: respMarca.marca.id,
      tipoId: respTipo.tipo.id,
      tamanho: tamanho.trim() || null,
      preco: precoNum,
      quantidade: 1,
      tipoMovimento: 'entrada_manual',
    })
    setEnviando(false)

    if (respEntrada.erro || !respEntrada.itemId) {
      setErro(respEntrada.erro ?? 'Não foi possível lançar a peça.')
      return
    }

    onAdicionada({
      id: respEntrada.itemId,
      marca: respMarca.marca.nome,
      tipo: respTipo.tipo.nome,
      modelo: null,
      tamanho: tamanho.trim() || null,
      preco: precoNum,
      saldo: 1,
    })
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Peça sem cadastro</span>
      </div>
      <div className="corpo">
        <div className="aviso ouro">
          <span className="icone">i</span>
          <span>Cadastra e já põe no carrinho. Para quando a peça não está no sistema e o cliente está esperando.</span>
        </div>
        <CampoComSugestoes label="Marca" value={marca} onChange={setMarca} opcoes={marcas} placeholder="Marca" />
        <div className="dupla">
          <CampoComSugestoes label="Tipo" value={tipo} onChange={setTipo} opcoes={tipos} placeholder="Camiseta" />
          <div className="campo">
            <label>Tamanho</label>
            <input className="entrada" value={tamanho} onChange={(e) => setTamanho(e.target.value)} />
          </div>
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
        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}
        <button className="botao" disabled={enviando} onClick={cadastrarEVender}>
          {enviando ? 'Cadastrando…' : 'Cadastrar e vender'}
        </button>
      </div>
    </div>
  )
}
