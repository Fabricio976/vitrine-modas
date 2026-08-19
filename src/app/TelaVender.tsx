'use client'

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { Doca } from '@/components/Doca'
import { IconeCheck } from '@/components/Icones'
import { ordenarTamanhos } from '@/lib/tamanhos'
import { validarRateio, type Pagamento, type FormaPagamento } from '@/lib/pagamentos'
import { reaisDePercentual, percentualDeReais } from '@/lib/desconto'
import { venderAgora, atualizarRetrato } from '@/lib/offline/sincronizar'
import { lerCatalogo, lerClientes, type LinhaCatalogo, type ClienteLocal } from '@/lib/offline/deposito'
import { criarCliente } from '@/actions/clientes'
import { entradaManual } from '@/actions/estoque'
import { criarMarca, acharOuCriarTipo } from '@/actions/catalogo'

type ItemCarrinho = {
  itemId: string
  marca: string
  tipo: string
  tamanho: string | null
  preco: number
  quantidade: number
  desconto: number
}

type Passo =
  | { nome: 'marca' }
  | { nome: 'tamanho'; marca: string }
  | { nome: 'peca'; marca: string; tamanho: string | null }
  | { nome: 'carrinho' }
  | { nome: 'pagamento' }
  | { nome: 'escolherCliente' }
  | { nome: 'confirmado'; total: number; formas: string[] }
  | { nome: 'pecaAvulsa' }

const FORMAS: { valor: FormaPagamento; rotulo: string }[] = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'cartao', rotulo: 'Cartão' },
  { valor: 'fiado', rotulo: 'Fiado' },
]

function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function TelaVender() {
  const [catalogo, setCatalogo] = useState<LinhaCatalogo[]>([])
  const [clientes, setClientes] = useState<ClienteLocal[]>([])
  const [carregando, setCarregando] = useState(true)
  const [passo, setPasso] = useState<Passo>({ nome: 'marca' })
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([])
  const [descontoReais, setDescontoReais] = useState(0)
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [formaEscolhida, setFormaEscolhida] = useState<FormaPagamento>('pix')
  const [buscaCliente, setBuscaCliente] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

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

  const marcasDisponiveis = useMemo(() => {
    const nomes = new Set(catalogo.filter((i) => i.saldo > 0).map((i) => i.marca))
    return [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [catalogo])

  const subtotal = useMemo(
    () => carrinho.reduce((acc, i) => acc + i.preco * i.quantidade, 0),
    [carrinho],
  )
  const descontoUnitarioMedio = subtotal > 0 ? descontoReais / Math.max(1, carrinho.reduce((a, i) => a + i.quantidade, 0)) : 0
  const totalLiquido = Math.max(0, subtotal - descontoReais)

  function tamanhosDaMarca(marca: string) {
    const linhas = catalogo.filter((i) => i.marca === marca && i.saldo > 0)
    const tamanhos = [...new Set(linhas.map((i) => i.tamanho))]
    return ordenarTamanhos(tamanhos)
  }

  function pecasDaSelecao(marca: string, tamanho: string | null) {
    return catalogo.filter((i) => i.marca === marca && i.tamanho === tamanho && i.saldo > 0)
  }

  function adicionarAoCarrinho(linha: LinhaCatalogo) {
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
          tamanho: linha.tamanho,
          preco: linha.preco,
          quantidade: 1,
          desconto: 0,
        },
      ]
    })
    setPasso({ nome: 'carrinho' })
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

  async function confirmarVenda() {
    setErro(null)
    const rateio = validarRateio(totalLiquido, pagamentos)
    if (!rateio.ok) {
      setErro(rateio.erro)
      return
    }

    setEnviando(true)
    const itens = carrinho.map((i) => ({
      itemId: i.itemId,
      quantidade: i.quantidade,
      precoUnitario: i.preco,
      descontoUnitario: descontoUnitarioMedio,
    }))
    const resultado = await venderAgora(itens, pagamentos)
    setEnviando(false)

    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }

    setPasso({ nome: 'confirmado', total: totalLiquido, formas: [...new Set(pagamentos.map((p) => p.forma))] })
  }

  function novaVenda() {
    setCarrinho([])
    setDescontoReais(0)
    setPagamentos([])
    setErro(null)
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
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <div className="miolo-vazio">
            <div className="destaque">Carregando…</div>
          </div>
        </div>
      </div>
    )
  }

  // ===================== B6 — confirmação =====================
  if (passo.nome === 'confirmado') {
    return (
      <div className="tela-app">
        <div className="topo">
          <div style={{ width: 27, height: 27, borderRadius: 8, overflow: 'hidden' }}>
            <Image src="/logo.png" alt="" width={27} height={27} style={{ objectFit: 'cover' }} />
          </div>
          <span className="titulo">Vender</span>
        </div>
        <div className="corpo" style={{ justifyContent: 'center' }}>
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
    return <TelaPecaAvulsa onVoltar={() => setPasso({ nome: 'marca' })} onAdicionada={adicionarAoCarrinho} />
  }

  // ===================== B1 — marca =====================
  if (passo.nome === 'marca') {
    return (
      <div className="tela-app">
        <div className="topo">
          <div style={{ width: 27, height: 27, borderRadius: 8, overflow: 'hidden' }}>
            <Image src="/logo.png" alt="" width={27} height={27} style={{ objectFit: 'cover' }} />
          </div>
          <span className="titulo">Vender</span>
          <span className="direita">
            {carrinho.length === 0 ? 'Carrinho vazio' : `${carrinho.length} peça${carrinho.length > 1 ? 's' : ''}`}
          </span>
        </div>
        <div className="corpo comdoca">
          <div className="passo">Toque 1 — qual marca?</div>
          {marcasDisponiveis.length === 0 ? (
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>Nenhuma marca com peça em estoque. Lance mercadoria em Estoque primeiro.</span>
            </div>
          ) : (
            <div className="opcoes duas">
              {marcasDisponiveis.map((marca) => (
                <button key={marca} className="opcao centro" onClick={() => setPasso({ nome: 'tamanho', marca })}>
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
          <button className="botao vazado" onClick={() => setPasso({ nome: 'pecaAvulsa' })}>
            + Peça sem cadastro
          </button>
        </div>
        <Doca />
      </div>
    )
  }

  // ===================== B2 — tamanho =====================
  if (passo.nome === 'tamanho') {
    const tamanhos = tamanhosDaMarca(passo.marca)
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'marca' })}>
            ‹
          </button>
          <span className="titulo">{passo.marca}</span>
          <span className="direita">{carrinho.length === 0 ? 'Carrinho vazio' : `${carrinho.length} peças`}</span>
        </div>
        <div className="corpo comdoca">
          <div className="passo">Toque 2 — qual tamanho?</div>
          <div className="opcoes tres">
            {tamanhos.map((tam) => (
              <button
                key={tam ?? '—'}
                className="opcao centro"
                onClick={() => setPasso({ nome: 'peca', marca: passo.marca, tamanho: tam })}
              >
                {tam ?? 'sem tam.'}
              </button>
            ))}
          </div>
        </div>
        <Doca />
      </div>
    )
  }

  // ===================== B3 — peça =====================
  if (passo.nome === 'peca') {
    const pecas = pecasDaSelecao(passo.marca, passo.tamanho)
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'tamanho', marca: passo.marca })}>
            ‹
          </button>
          <span className="titulo">
            {passo.marca} · {passo.tamanho ?? 'sem tam.'}
          </span>
          <span className="direita">{carrinho.length === 0 ? 'Carrinho vazio' : `${carrinho.length} peças`}</span>
        </div>
        <div className="corpo comdoca">
          <div className="passo">Toque 3 — qual peça?</div>
          <div className="opcoes">
            {pecas.map((linha) => (
              <button key={linha.id} className="opcao" onClick={() => adicionarAoCarrinho(linha)}>
                <span>
                  {linha.tipo}
                  <br />
                  <span className="contagem">
                    {linha.marca} · {linha.tamanho ?? 'sem tam.'} · R$ {formatarReal(linha.preco)}
                  </span>
                </span>
                <span className={`chip ${linha.saldo <= 1 ? 'atencao' : 'ouro'}`}>{linha.saldo} peça{linha.saldo > 1 ? 's' : ''}</span>
              </button>
            ))}
          </div>
        </div>
        <Doca />
      </div>
    )
  }

  // ===================== B4 — carrinho e desconto =====================
  if (passo.nome === 'carrinho') {
    const percentual = totalLiquido >= 0 ? percentualDeReais(subtotal, descontoReais) : 0

    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => setPasso({ nome: 'marca' })}>
            ‹
          </button>
          <span className="titulo">Carrinho</span>
          <span className="direita">{carrinho.length} peças</span>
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
                    <div className="nome">
                      {item.tipo} {item.marca} {item.tamanho ?? ''}
                    </div>
                    <div className="sub">
                      {item.quantidade} × R$ {formatarReal(item.preco)}
                    </div>
                  </div>
                  <div className="valor">{formatarReal(item.preco * item.quantidade)}</div>
                </div>
              ))}
            </div>
          )}

          <button className="botao vazado menor" onClick={() => setPasso({ nome: 'marca' })}>
            + Adicionar outra peça
          </button>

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
              <div className="total desconto" style={{ marginTop: 4 }}>
                <span>Desconto</span>
                <span className="num">− R$ {formatarReal(descontoReais)}</span>
              </div>
            )}
            <div className="total grande" style={{ marginTop: 8 }}>
              <span className="rotulo">Total</span>
              <span className="num">R$ {formatarReal(totalLiquido)}</span>
            </div>
          </div>

          <button
            className="botao"
            disabled={carrinho.length === 0}
            onClick={() => {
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
            ‹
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

  // ===================== B5/F1 — pagamento =====================
  const pago = totalPago(pagamentos)
  const falta = Math.round((totalLiquido - pago) * 100) / 100

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => setPasso({ nome: 'carrinho' })}>
          ‹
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
                  className={`opcao centro${formaEscolhida === f.valor ? ' escolhida' : ''}`}
                  onClick={() => {
                    setFormaEscolhida(f.valor)
                    if (f.valor === 'fiado') {
                      setPasso({ nome: 'escolherCliente' })
                    } else {
                      adicionarPagamento(f.valor)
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
              Fecha certo: <strong style={{ display: 'inline' }}>R$ {formatarReal(pago)}</strong>.
            </span>
          </div>
        )}

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        <button className="botao" disabled={falta !== 0 || enviando} onClick={confirmarVenda}>
          {enviando ? 'Enviando…' : 'Confirmar venda'}
        </button>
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
  const [telefone, setTelefone] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function cadastrar() {
    setErro(null)
    setEnviando(true)
    const resultado = await criarCliente(nome, telefone)
    setEnviando(false)
    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }
    if (resultado.clienteId) {
      onCriado({ id: resultado.clienteId, nome: nome.trim(), telefone: telefone.trim() || null, saldo: 0 })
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
          <input className="entrada" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(88) 9····-····" />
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
      <p style={{ fontSize: 12, color: 'var(--txt3)', margin: 0 }}>Precisa de internet para cadastrar uma pessoa nova.</p>
    </>
  )
}

function TelaPecaAvulsa({
  onVoltar,
  onAdicionada,
}: {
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
      tamanho: tamanho.trim() || null,
      preco: precoNum,
      saldo: 1,
    })
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          ‹
        </button>
        <span className="titulo">Peça sem cadastro</span>
      </div>
      <div className="corpo">
        <div className="aviso ouro">
          <span className="icone">i</span>
          <span>Cadastra e já põe no carrinho. Para quando a peça não está no sistema e o cliente está esperando.</span>
        </div>
        <div className="campo">
          <label>Marca</label>
          <input className="entrada" value={marca} onChange={(e) => setMarca(e.target.value)} />
        </div>
        <div className="dupla">
          <div className="campo">
            <label>Tipo</label>
            <input className="entrada" value={tipo} onChange={(e) => setTipo(e.target.value)} />
          </div>
          <div className="campo">
            <label>Tamanho</label>
            <input className="entrada" value={tamanho} onChange={(e) => setTamanho(e.target.value)} />
          </div>
        </div>
        <div className="campo">
          <label>Preço de venda</label>
          <input className="entrada" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="0,00" />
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
