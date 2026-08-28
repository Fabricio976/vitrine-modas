'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque } from '@/lib/cache/invalidar'

import { useRouter } from 'next/navigation'
import { IconeDocumento, IconeCheck, IconeSetaEsquerda } from '@/components/Icones'
import { AvisoErro } from '@/components/AvisoErro'
import { normalizar } from '@/lib/texto'
import { analisarNotas, importarNota, aprenderAlias, type AnaliseNota } from '@/actions/nota'
import { listarMarcas, listarTipos, criarMarca, acharOuCriarTipo, type Marca, type TipoPeca } from '@/actions/catalogo'
import { formatarReal } from '@/lib/formatar'

function formatarKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Junta o que o SWR já sabe com o que o assistente acabou de criar nesta sessão do wizard, sem duplicar. */
function mesclar<T extends { id: string }>(base: T[], adicionados: T[]): T[] {
  const idsBase = new Set(base.map((b) => b.id))
  const novos = adicionados.filter((a) => !idsBase.has(a.id))
  return novos.length > 0 ? [...base, ...novos] : base
}

type LinhaEditavel = {
  chave: string
  tipoId: string | null
  tipoTexto: string
  termoTipo: string
  tipoEraDesconhecido: boolean
  tamanho: string | null
  quantidade: number
  preco: number
  custo: number
  origens: string[]
  codigosBarras: string[]
}

export default function PaginaNota() {
  const router = useRouter()
  const [marcasNovas, setMarcasNovas] = useState<Marca[]>([])
  const [tiposNovos, setTiposNovos] = useState<TipoPeca[]>([])

  const [arquivos, setArquivos] = useState<File[]>([])
  const [analisando, setAnalisando] = useState(false)
  const [erroUpload, setErroUpload] = useState<string | null>(null)

  const [fila, setFila] = useState<AnaliseNota[]>([])
  const [indice, setIndice] = useState(0)
  const [linhas, setLinhas] = useState<LinhaEditavel[]>([])
  const [marcaId, setMarcaId] = useState<string | null>(null)
  const [marcaTexto, setMarcaTexto] = useState('')
  const [marcaConfirmada, setMarcaConfirmada] = useState(false)
  const [sugestaoMarca, setSugestaoMarca] = useState<Marca | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  const { data: swrMarcas, error: erroMarcas } = useSWR(chaves.catalogoMarcas(), listarMarcas)
  const { data: swrTipos, error: erroTipos } = useSWR(chaves.catalogoTipos(), listarTipos)
  const erroCarregamentoCatalogo = erroMarcas ?? erroTipos

  const marcas = useMemo(() => mesclar(swrMarcas ?? [], marcasNovas), [swrMarcas, marcasNovas])
  const tipos = useMemo(() => mesclar(swrTipos ?? [], tiposNovos), [swrTipos, tiposNovos])

  const analise = fila[indice] ?? null

  function carregarNaTela(a: AnaliseNota) {
    setErro(null)
    setSugestaoMarca(null)
    setMarcaConfirmada(false)
    setMarcaId(a.marcaId)
    // Palpite tirado da razão social fica de fora do campo: ele acerta por
    // coincidência ("ONDAS IND.E COM." vende como Greenish) e um campo já
    // preenchido convida a confirmar no automático.
    setMarcaTexto(a.origemMarca === 'razao-social' ? '' : (a.marcaNome ?? ''))
    setLinhas(
      a.linhas.map((l) => ({
        chave: l.chave,
        tipoId: l.tipoId,
        tipoTexto: l.tipoId ? (tipos.find((t) => t.id === l.tipoId)?.nome ?? '') : l.termoTipo,
        termoTipo: l.termoTipo,
        tipoEraDesconhecido: l.tipoId === null,
        tamanho: l.tamanho,
        quantidade: l.quantidade,
        preco: l.precoSugerido,
        custo: l.custoUnitario,
        origens: l.origens,
        codigosBarras: l.codigosBarras,
      })),
    )
  }

  async function ler() {
    if (arquivos.length === 0) return
    setErroUpload(null)
    setAnalisando(true)

    const fd = new FormData()
    arquivos.forEach((a) => fd.append('arquivos', a))
    const r = await analisarNotas(fd)
    setAnalisando(false)

    if (r.erro || !r.analises?.length) {
      setErroUpload(r.erro ?? 'Não foi possível ler as notas.')
      return
    }

    setFila(r.analises)
    setIndice(0)
    carregarNaTela(r.analises[0])
  }

  function atualizarLinha(chave: string, campo: keyof LinhaEditavel, valor: unknown) {
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, [campo]: valor } : l)))
  }

  async function tentarResolverMarca(opts?: { forcarNovaMarca?: boolean; sugestaoEscolhida?: Marca }) {
    setErro(null)
    if (!marcaTexto.trim()) {
      setErro('Informe a marca.')
      return
    }
    setEnviando(true)

    let resolvidoId: string | undefined
    let resolvidoNome = marcaTexto.trim()

    if (opts?.sugestaoEscolhida) {
      resolvidoId = opts.sugestaoEscolhida.id
      resolvidoNome = opts.sugestaoEscolhida.nome
    } else {
      const existente = marcas.find((m) => normalizar(m.nome) === normalizar(marcaTexto))
      if (existente) {
        resolvidoId = existente.id
        resolvidoNome = existente.nome
      }
    }

    if (!resolvidoId) {
      const resp = await criarMarca(marcaTexto.trim(), opts?.forcarNovaMarca ?? false)
      if (resp.erro) {
        setEnviando(false)
        setErro(resp.erro)
        return
      }
      if (resp.sugestao) {
        setEnviando(false)
        setSugestaoMarca(resp.sugestao)
        return
      }
      resolvidoId = resp.marca!.id
      resolvidoNome = resp.marca!.nome
      setMarcasNovas((atual) => [...atual, resp.marca!])
      invalidarCatalogo()
    }

    setSugestaoMarca(null)
    setMarcaTexto(resolvidoNome)
    setMarcaId(resolvidoId)
    setMarcaConfirmada(true)
    setEnviando(false)
  }

  async function confirmar() {
    if (!marcaId) {
      setErro('Escolha a marca.')
      return
    }
    if (linhas.some((l) => !l.tipoId && !l.tipoTexto.trim())) {
      setErro('Há linhas sem tipo de peça definido.')
      return
    }
    if (linhas.some((l) => l.quantidade <= 0 || l.preco <= 0)) {
      setErro('Há linhas com quantidade ou preço inválidos.')
      return
    }

    setErro(null)
    setEnviando(true)

    // Termos que a nota trouxe e o dicionário não conhecia são resolvidos aqui
    // cria o tipo se for mesmo novo, acha se o texto já bate com um
    // existente e ensinados ao dicionário uma vez, para a próxima nota resolver sozinha
    const resolvidosNesteLote = new Map<string, TipoPeca>()
    const linhasResolvidas: (LinhaEditavel & { tipoId: string })[] = []

    for (const l of linhas) {
      if (l.tipoId) {
        linhasResolvidas.push({ ...l, tipoId: l.tipoId })
        continue
      }

      const chaveTermo = normalizar(l.tipoTexto)
      let tipoResolvido = resolvidosNesteLote.get(chaveTermo)

      if (!tipoResolvido) {
        const resp = await acharOuCriarTipo(l.tipoTexto)
        if (resp.erro || !resp.tipo) {
          setEnviando(false)
          setErro(resp.erro ?? 'Não foi possível cadastrar o tipo de peça.')
          return
        }
        tipoResolvido = resp.tipo
        resolvidosNesteLote.set(chaveTermo, tipoResolvido)
      }

      if (l.tipoEraDesconhecido && l.termoTipo) await aprenderAlias(tipoResolvido.id, l.termoTipo)
      linhasResolvidas.push({ ...l, tipoId: tipoResolvido.id })
    }

    if (resolvidosNesteLote.size > 0) {
      setTiposNovos((atual) => mesclar(atual, [...resolvidosNesteLote.values()]))
      invalidarCatalogo()
    }

    const r = await importarNota(
      marcaId,
      linhasResolvidas.map((l) => ({
        tipoId: l.tipoId,
        tamanho: l.tamanho,
        quantidade: l.quantidade,
        preco: l.preco,
        custo: l.custo || null,
        origem: l.origens.join(' | '),
        codigosBarras: l.codigosBarras,
      })),
      analise?.cabecalho.chaveAcesso ?? null,
      analise?.cabecalho.cnpj ?? null,
    )

    setEnviando(false)
    if (r.erro) {
      setErro(r.erro)
      return
    }

    invalidarEstoque()

    const proximo = indice + 1
    if (proximo < fila.length) {
      setIndice(proximo)
      carregarNaTela(fila[proximo])
      return
    }

    router.push('/estoque')
  }

  if (!analise) {
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => router.push('/estoque')}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Entrada por nota</span>
        </div>
        <div className="corpo">
          <label className="solta" style={{ cursor: 'pointer', display: 'block' }}>
            <input
              type="file"
              accept="application/pdf,text/xml,application/xml,.pdf,.xml"
              multiple
              hidden
              onChange={(e) => setArquivos(Array.from(e.target.files ?? []))}
            />
            <span className="glifo" style={{ fontSize: 32, color: 'var(--txt3)', display: 'inline-flex' }}>
              <IconeDocumento width={32} height={32} />
            </span>
            <div style={{ fontWeight: 700, color: 'var(--txt)', marginTop: 10, fontSize: 16.5 }}>
              Anexar PDF ou XML das notas
            </div>
            <div style={{ fontSize: 13.5, marginTop: 3 }}>Pode mandar mais de uma de uma vez</div>
          </label>

          {erroCarregamentoCatalogo && (
            <AvisoErro mensagem={`${erroCarregamentoCatalogo.message} Marcas e tipos de peça podem não aparecer ao conferir a nota.`} />
          )}

          {arquivos.length > 0 && (
            <div className="cartao lista">
              {arquivos.map((a, i) => (
                <div className="linha" key={i}>
                  <div className="info">
                    <div className="nome">{a.name}</div>
                    <div className="sub">{formatarKb(a.size)}</div>
                  </div>
                  <span className="chip ok">pronto</span>
                </div>
              ))}
            </div>
          )}

          {erroUpload && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erroUpload}</span>
            </div>
          )}

          <button className="botao" disabled={arquivos.length === 0 || analisando} onClick={ler}>
            {analisando
              ? 'Lendo…'
              : arquivos.length === 0
                ? 'Anexe ao menos uma nota'
                : `Ler ${arquivos.length === 1 ? 'a nota' : `as ${arquivos.length} notas`}`}
          </button>
        </div>
      </div>
    )
  }

  // Passo obrigatório, mesmo com a marca já reconhecida pelo CNPJ. A nota
  // inteira entra no estoque sob esta marca, e desfazer isso depois é caro
  // perto do clique que custa aqui
  if (!marcaConfirmada) {
    const origem = analise.origemMarca
    const sugestaoFraca = origem === 'razao-social' ? analise.marcaNome : null

    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => router.push('/estoque')}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Conferir a marca</span>
          {fila.length > 1 && <span className="direita">Nota {indice + 1} de {fila.length}</span>}
        </div>
        <div className="corpo">
          {fila.length > 1 && (
            <div className="progresso">
              {fila.map((_, i) => (
                <span key={i} className={i < indice ? 'feito' : ''} />
              ))}
            </div>
          )}

          {origem === 'cnpj' ? (
            <div className="aviso ok">
              <span className="icone">
                <IconeCheck width={12} height={12} />
              </span>
              <span>
                <strong>Já conheço esta empresa</strong>
                Nas notas anteriores dela você lançou como{' '}
                <strong style={{ display: 'inline' }}>{analise.marcaNome}</strong>. Confere?
              </span>
            </div>
          ) : origem === 'catalogo' || origem === 'email' ? (
            <div className="aviso atencao">
              <span className="icone">?</span>
              <span>
                <strong>Confira a marca antes de lançar</strong>
                {origem === 'email'
                  ? 'Deduzi pelo e-mail impresso na nota. Se não for essa, corrija abaixo.'
                  : 'Esse nome já existe no seu catálogo. Se não for essa marca, corrija abaixo.'}
              </span>
            </div>
          ) : (
            <div className="aviso atencao">
              <span className="icone">?</span>
              <span>
                <strong>Não identifiquei a marca</strong>
                {analise.cabecalho.emitente
                  ? `Quem emitiu foi "${analise.cabecalho.emitente}" — essa é a razão social, que muitas vezes não é o nome da marca. Qual marca é essa?`
                  : 'A nota não diz sob qual marca esta empresa vende. Qual marca é essa?'}
              </span>
            </div>
          )}

          <div className="campo">
            <label>Marca</label>
            <input
              className="entrada"
              value={marcaTexto}
              onChange={(e) => {
                setMarcaTexto(e.target.value)
                setSugestaoMarca(null)
              }}
              placeholder="Nome da marca"
            />
          </div>

          {sugestaoFraca && marcaTexto.trim() === '' && (
            <button
              className="botao vazado menor"
              onClick={() => setMarcaTexto(sugestaoFraca)}
            >
              Usar &ldquo;{sugestaoFraca}&rdquo; da razão social
            </button>
          )}

          {sugestaoMarca && (
            <div className="cartao ouro">
              <div style={{ fontSize: 14.5, color: 'var(--ouro-claro)', fontWeight: 500 }}>
                Você quis dizer <strong style={{ display: 'inline' }}>{sugestaoMarca.nome}</strong>?
              </div>
              <div style={{ display: 'flex', gap: 9, marginTop: 13 }}>
                <button
                  className="botao menor"
                  style={{ flex: 1 }}
                  disabled={enviando}
                  onClick={() => tentarResolverMarca({ sugestaoEscolhida: sugestaoMarca })}
                >
                  Sim, é essa
                </button>
                <button
                  className="botao vazado menor"
                  style={{ flex: 1 }}
                  disabled={enviando}
                  onClick={() => tentarResolverMarca({ forcarNovaMarca: true })}
                >
                  Criar nova
                </button>
              </div>
            </div>
          )}

          {erro && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erro}</span>
            </div>
          )}

          {!sugestaoMarca && (
            <button className="botao" disabled={enviando} onClick={() => tentarResolverMarca()}>
              {enviando ? 'Confirmando…' : 'Confirmar marca'}
            </button>
          )}

          {analise.cabecalho.cnpj && origem !== 'cnpj' && (
            <div className="aviso ok">
              <span className="icone">
                <IconeCheck width={12} height={12} />
              </span>
              <span>Na próxima nota dessa empresa, a marca já vem preenchida sozinha.</span>
            </div>
          )}
        </div>
      </div>
    )
  }

  const totalPecas = linhas.reduce((s, l) => s + l.quantidade, 0)
  const totalCusto = linhas.reduce((s, l) => s + l.custo * l.quantidade, 0)
  const divergencia = analise.cabecalho.valorTotal !== null ? Math.abs(totalCusto - analise.cabecalho.valorTotal) : 0
  const ultimaNota = indice + 1 >= fila.length

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/estoque')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Conferir</span>
        {fila.length > 1 && <span className="direita">Nota {indice + 1} de {fila.length}</span>}
      </div>
      <div className="corpo">
        {fila.length > 1 && (
          <div className="progresso">
            {fila.map((_, i) => (
              <span key={i} className={i < indice ? 'feito' : ''} />
            ))}
          </div>
        )}

        {analise.jaImportada && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>Esta nota já foi importada antes. Confirmar de novo vai duplicar o estoque.</span>
          </div>
        )}

        {analise.viaIa && (
          <div className="aviso ouro">
            <span className="icone">i</span>
            <span>Layout desconhecido — a leitura foi feita por IA. Confira com atenção.</span>
          </div>
        )}

        <div className="cartao" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16.5 }}>{marcaTexto}</div>
            <div style={{ fontSize: 12.5, color: 'var(--txt3)', marginTop: 2 }}>
              {linhas.length} linha{linhas.length === 1 ? '' : 's'} · {totalPecas} peça{totalPecas === 1 ? '' : 's'} · R${' '}
              {formatarReal(totalCusto)}
            </div>
          </div>
          <button
            className="chip ok"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
            onClick={() => setMarcaConfirmada(false)}
            title="Trocar a marca desta nota"
          >
            marca <IconeCheck width={11} height={11} />
          </button>
        </div>

        <div className="passo">Viraram {linhas.length} linha{linhas.length === 1 ? '' : 's'} de estoque</div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {linhas.map((l) => (
            <div className="cartao" key={l.chave} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--txt3)' }}>{l.origens.join(' · ')}</div>

              {l.tipoEraDesconhecido && (
                <div className="campo">
                  <label>Tipo de peça · termo novo &ldquo;{l.termoTipo}&rdquo;</label>
                  <input
                    className="entrada"
                    style={{ borderColor: l.tipoTexto.trim() ? undefined : 'var(--aten)' }}
                    list={`tipos-${l.chave}`}
                    value={l.tipoTexto}
                    onChange={(e) => {
                      atualizarLinha(l.chave, 'tipoTexto', e.target.value)
                      atualizarLinha(l.chave, 'tipoId', null)
                    }}
                    placeholder="Nome do tipo de peça"
                  />
                  <datalist id={`tipos-${l.chave}`}>
                    {tipos.map((t) => (
                      <option key={t.id} value={t.nome} />
                    ))}
                  </datalist>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.7fr 1fr', gap: 8 }}>
                <div className="campo">
                  <label>Tamanho</label>
                  <input
                    className="entrada"
                    style={{ padding: '9px 10px', textAlign: 'center' }}
                    value={l.tamanho ?? ''}
                    onChange={(e) => atualizarLinha(l.chave, 'tamanho', e.target.value.toUpperCase() || null)}
                    placeholder="sem tam."
                  />
                </div>
                <div className="campo">
                  <label>Peças</label>
                  <input
                    className="entrada"
                    style={{ padding: '9px 10px', textAlign: 'center' }}
                    type="number"
                    min={1}
                    step={1}
                    value={l.quantidade}
                    onChange={(e) => atualizarLinha(l.chave, 'quantidade', Number(e.target.value) || 0)}
                  />
                </div>
                <div className="campo">
                  <label>Preço venda</label>
                  <input
                    className="entrada"
                    style={{ padding: '9px 10px', textAlign: 'center' }}
                    type="number"
                    min={0}
                    step="0.01"
                    value={l.preco}
                    onChange={(e) => atualizarLinha(l.chave, 'preco', Number(e.target.value.replace(',', '.')) || 0)}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {divergencia > 0.5 && (
          <div className="aviso atencao">
            <span className="icone">!</span>
            <span>
              O custo somado não bate com o total da nota — diferença de{' '}
              <strong style={{ display: 'inline' }}>R$ {formatarReal(divergencia)}</strong>. Confira as quantidades.
            </span>
          </div>
        )}

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        <button className="botao" disabled={enviando} onClick={confirmar}>
          {enviando ? 'Importando…' : ultimaNota ? 'Confirmar e lançar no estoque' : `Confirmar e ir para a nota ${indice + 2}`}
        </button>
      </div>
    </div>
  )
}
