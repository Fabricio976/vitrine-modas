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
import { arredondarPreco, calcularPrecoVenda, custoComImposto } from '@/lib/preco'

function formatarKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Lê um percentual digitado, aceitando vírgula.
 *
 * Campo vazio ou rabisco vira 0 — que aqui significa "não acrescenta nada",
 * um estado legítimo, e não um erro escondido: quem valida se a nota pode ser
 * confirmada é `confirmar()`, olhando o preço final de cada linha.
 */
function percentual(texto: string): number {
  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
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
  modelo: string | null
  quantidade: number
  preco: number
  custo: number
  origens: string[]
  codigosBarras: string[]
  codigosIdentificacao: string[]
  // Se ficar desmarcada, a linha não entra nesta confirmação -- continua
  // disponível para lançar depois, reenviando o mesmo arquivo.
  selecionada: boolean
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

  // Percentuais desta nota, como texto para o campo poder ficar vazio: enquanto
  // não são informados, o preço mostrado é o próprio custo da nota.
  const [imposto, setImposto] = useState('')
  const [margem, setMargem] = useState('')

  // Atalho para pré-selecionar de uma vez as linhas com preço a partir de um
  // valor (ex.: peças acima de R$70 têm outro cálculo de imposto e lançam
  // agora; o resto fica pra próxima leitura desta mesma nota).
  const [limiarPreco, setLimiarPreco] = useState('')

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
    // Cada nota tem seus próprios percentuais: a antecipação depende da UF do
    // emitente e a margem é decisão de quem está conferindo.
    setImposto('')
    setMargem('')
    setLimiarPreco('')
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
        modelo: l.modelo,
        quantidade: l.quantidade,
        // Sem imposto nem margem ainda: o preço nasce igual ao custo da nota.
        preco: l.custoUnitario,
        custo: l.custoUnitario,
        origens: l.origens,
        codigosBarras: l.codigosBarras,
        codigosIdentificacao: l.codigosIdentificacao,
        selecionada: true,
      })),
    )
  }

  /**
   * Marca ou desmarca de uma vez todas as linhas com custo a partir de `limite`.
   *
   * Compara contra o custo, não o preço de venda: a banda de imposto é sempre
   * decidida pelo custo da peça, e o preço muda conforme imposto/margem são
   * digitados — usar `preco` faria o corte mudar de sentido dependendo da
   * ordem em que os campos desta tela são preenchidos.
   */
  function aplicarLimiar() {
    const limite = Number(limiarPreco.replace(',', '.'))
    if (!Number.isFinite(limite) || limite <= 0) return
    setLinhas((ls) => ls.map((l) => ({ ...l, selecionada: l.custo >= limite })))
  }

  /** Avança para a próxima nota da fila, ou volta ao estoque se esta era a última. */
  function avancar() {
    const proximo = indice + 1
    if (proximo < fila.length) {
      setIndice(proximo)
      carregarNaTela(fila[proximo])
      return
    }
    router.push('/estoque')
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

  /**
   * Repreça todas as linhas a partir do custo da nota.
   *
   * Recalcula tudo, inclusive linhas que já tinham preço digitado à mão: mexer
   * no percentual é declarar que a regra da nota inteira mudou. Com os dois
   * campos vazios o preço volta a ser o próprio custo, sem arredondar — é o
   * valor que está na nota, e é o que se espera ver ao abrir a conferência.
   */
  function repricar(textoImposto: string, textoMargem: string) {
    const impostoNum = percentual(textoImposto)
    const margemNum = percentual(textoMargem)
    const semRegra = textoImposto.trim() === '' && textoMargem.trim() === ''

    setLinhas((ls) =>
      ls.map((l) => ({
        ...l,
        preco: semRegra
          ? l.custo
          : calcularPrecoVenda(custoComImposto(l.custo, impostoNum), margemNum),
      })),
    )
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
    const selecionadas = linhas.filter((l) => l.selecionada)

    if (selecionadas.length === 0) {
      setErro('Selecione ao menos uma peça para lançar agora.')
      return
    }
    if (!marcaId) {
      setErro('Escolha a marca.')
      return
    }
    if (selecionadas.some((l) => !l.tipoId && !l.tipoTexto.trim())) {
      setErro('Há linhas sem tipo de peça definido.')
      return
    }
    if (selecionadas.some((l) => l.quantidade <= 0 || l.preco <= 0)) {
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

    for (const l of selecionadas) {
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
        // Rede de segurança: preço sempre fechado, mesmo que a linha tenha
        // sido editada à mão sem passar pelo onBlur (ex.: setinha do campo
        // numérico mexendo em centavos, um clique por fora do teclado).
        preco: arredondarPreco(l.preco),
        // O custo gravado é o real: o da nota mais o imposto pago por fora.
        // É esse número que faz o relatório de lucro dizer a verdade.
        custo: l.custo ? custoComImposto(l.custo, percentual(imposto)) : null,
        origem: l.origens.join(' | '),
        modelo: l.modelo,
        codigosBarras: l.codigosBarras,
        codigosIdentificacao: l.codigosIdentificacao,
        chave: l.chave,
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
    avancar()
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
          <label className="solta cursor-pointer block">
            <input
              type="file"
              accept="application/pdf,text/xml,application/xml,.pdf,.xml"
              multiple
              hidden
              onChange={(e) => setArquivos(Array.from(e.target.files ?? []))}
            />
            <span className="glifo text-[32px] text-txt3 inline-flex">
              <IconeDocumento width={32} height={32} />
            </span>
            <div className="font-bold text-txt mt-2.5 text-[16.5px]">
              Anexar PDF ou XML das notas
            </div>
            <div className="text-[13.5px] mt-[3px]">Pode mandar mais de uma de uma vez</div>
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
                <strong className="inline">{analise.marcaNome}</strong>. Confere?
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
              <div className="text-[14.5px] text-ouro-claro font-medium">
                Você quis dizer <strong className="inline">{sugestaoMarca.nome}</strong>?
              </div>
              <div className="flex gap-[9px] mt-[13px]">
                <button
                  className="botao menor flex-1"
                  disabled={enviando}
                  onClick={() => tentarResolverMarca({ sugestaoEscolhida: sugestaoMarca })}
                >
                  Sim, é essa
                </button>
                <button
                  className="botao vazado menor flex-1"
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

  const ultimaNota = indice + 1 >= fila.length

  // Uma visita anterior (importação parcial) já lançou todas as linhas que
  // sobravam nesta leitura — não há mais nada para conferir aqui.
  if (linhas.length === 0) {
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
          <div className="aviso ok">
            <span className="icone">
              <IconeCheck width={12} height={12} />
            </span>
            <span>Todas as peças desta nota já foram lançadas antes. Nada para fazer aqui.</span>
          </div>
          <button className="botao" onClick={avancar}>
            {ultimaNota ? 'Voltar ao estoque' : `Ir para a nota ${indice + 2}`}
          </button>
        </div>
      </div>
    )
  }

  const totalPecas = linhas.reduce((s, l) => s + l.quantidade, 0)
  const totalCusto = linhas.reduce((s, l) => s + l.custo * l.quantidade, 0)
  const selecionadas = linhas.filter((l) => l.selecionada)
  const totalPecasSelecionadas = selecionadas.reduce((s, l) => s + l.quantidade, 0)
  const divergencia = analise.cabecalho.valorTotal !== null ? Math.abs(totalCusto - analise.cabecalho.valorTotal) : 0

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

        {analise.linhasJaLancadas > 0 && (
          <div className="aviso ok">
            <span className="icone">
              <IconeCheck width={12} height={12} />
            </span>
            <span>
              {analise.linhasJaLancadas} linha{analise.linhasJaLancadas === 1 ? '' : 's'} desta nota já{' '}
              {analise.linhasJaLancadas === 1 ? 'foi lançada' : 'foram lançadas'} antes — mostrando só o restante.
            </span>
          </div>
        )}

        <div className="cartao flex justify-between items-center gap-2.5">
          <div>
            <div className="font-bold text-[16.5px]">{marcaTexto}</div>
            <div className="text-[12.5px] text-txt3 mt-0.5">
              {linhas.length} linha{linhas.length === 1 ? '' : 's'} · {totalPecas} peça{totalPecas === 1 ? '' : 's'} · R${' '}
              {formatarReal(totalCusto)}
            </div>
            {selecionadas.length < linhas.length && (
              <div className="text-[12.5px] text-ouro mt-0.5">
                {selecionadas.length} de {linhas.length} selecionada{selecionadas.length === 1 ? '' : 's'} para lançar
                agora ({totalPecasSelecionadas} peça{totalPecasSelecionadas === 1 ? '' : 's'})
              </div>
            )}
          </div>
          <button
            className="chip ok inline-flex items-center gap-1 cursor-pointer"
            onClick={() => setMarcaConfirmada(false)}
            title="Trocar a marca desta nota"
          >
            marca <IconeCheck width={11} height={11} />
          </button>
        </div>

        <div className="cartao flex flex-col gap-2">
          <div className="campo">
            <label>Selecionar peças a partir de (R$)</label>
            <div className="grid grid-cols-[30%_70%] gap-2">
              <input
                className="entrada"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={limiarPreco}
                onChange={(e) => setLimiarPreco(e.target.value)}
                placeholder="ex.: 70"
              />
              <button type="button" className="botao vazado menor" onClick={aplicarLimiar}>
                Aplicar
              </button>
            </div>
          </div>
        </div>

        <div className="cartao flex flex-col gap-2">
          <div className="text-xs text-txt3">
            Preço de venda de todas as linhas
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="campo">
              <label>Imposto por fora %</label>
              <input
                className="entrada text-center"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={imposto}
                onChange={(e) => {
                  setImposto(e.target.value)
                  repricar(e.target.value, margem)
                }}
                placeholder="0"
              />
            </div>
            <div className="campo">
              <label>Margem %</label>
              <input
                className="entrada text-center"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={margem}
                onChange={(e) => {
                  setMargem(e.target.value)
                  repricar(imposto, e.target.value)
                }}
                placeholder="0"
              />
            </div>
          </div>
          <div className="text-xs text-txt3">
            {imposto.trim() === '' && margem.trim() === ''
              ? 'Sem percentual: o preço abaixo é o custo que veio da nota.'
              : `Custo + ${percentual(imposto)}% de imposto, com ${percentual(margem)}% de margem, arredondado para múltiplo de 5.`}
          </div>
        </div>

        <div className="passo">Viraram {linhas.length} linha{linhas.length === 1 ? '' : 's'} de estoque</div>

        <div className="flex flex-col gap-2.5">
          {linhas.map((l) => (
            <div className="cartao flex flex-col gap-2" key={l.chave} style={{ opacity: l.selecionada ? 1 : 0.55 }}>
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-txt3">{l.origens.join(' · ')}</div>
                <label className="flex items-center gap-1.5 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    className="marcador"
                    checked={l.selecionada}
                    onChange={(e) => atualizarLinha(l.chave, 'selecionada', e.target.checked)}
                  />
                  <span className="text-[12.5px] font-semibold text-txt2">Lançar agora</span>
                </label>
              </div>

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

              <div className="grid grid-cols-[1fr_0.7fr_1fr] gap-2">
                <div className="campo">
                  <label>Tamanho</label>
                  <input
                    className="entrada px-[10px] py-[9px] text-center"
                    value={l.tamanho ?? ''}
                    onChange={(e) => atualizarLinha(l.chave, 'tamanho', e.target.value.toUpperCase() || null)}
                    placeholder="sem tam."
                  />
                </div>
                <div className="campo">
                  <label>Peças</label>
                  <input
                    className="entrada px-[10px] py-[9px] text-center"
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
                    className="entrada px-[10px] py-[9px] text-center"
                    type="number"
                    min={0}
                    step="0.01"
                    value={l.preco}
                    onChange={(e) => atualizarLinha(l.chave, 'preco', Number(e.target.value.replace(',', '.')) || 0)}
                    onBlur={(e) => {
                      const digitado = Number(e.target.value.replace(',', '.')) || 0
                      if (digitado > 0) atualizarLinha(l.chave, 'preco', arredondarPreco(digitado))
                    }}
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
              <strong className="inline">R$ {formatarReal(divergencia)}</strong>. Confira as quantidades.
            </span>
          </div>
        )}

        {erro && (
          <div className="aviso erro">
            <span className="icone">!</span>
            <span>{erro}</span>
          </div>
        )}

        {selecionadas.length < linhas.length && selecionadas.length > 0 && (
          <div className="dica">
            As {totalPecas - totalPecasSelecionadas} peça{totalPecas - totalPecasSelecionadas === 1 ? '' : 's'} não
            selecionada{totalPecas - totalPecasSelecionadas === 1 ? '' : 's'} continua{totalPecas - totalPecasSelecionadas === 1 ? '' : 'm'} nesta
            nota — envie o mesmo arquivo depois para lançá-la{totalPecas - totalPecasSelecionadas === 1 ? '' : 's'} com
            outro cálculo de imposto ou margem.
          </div>
        )}

        <button className="botao" disabled={enviando || selecionadas.length === 0} onClick={confirmar}>
          {enviando
            ? 'Importando…'
            : selecionadas.length === 0
              ? 'Selecione ao menos uma peça'
              : ultimaNota
                ? `Lançar ${totalPecasSelecionadas} peça${totalPecasSelecionadas === 1 ? '' : 's'} no estoque`
                : `Lançar e ir para a nota ${indice + 2}`}
        </button>
      </div>
    </div>
  )
}
