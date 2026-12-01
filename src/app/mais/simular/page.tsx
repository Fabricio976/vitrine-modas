'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Topo } from '@/components/Topo'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { ImpostoDaNota } from '@/components/ImpostoDaNota'
import { IconeDocumento } from '@/components/Icones'
import { lerNotaParaSimulacao, type NotaParaSimular } from '@/actions/nota'
import { useEnvio } from '@/lib/useEnvio'
import { ALIQUOTA_INTERNA_PB, percentual, simularNota, type PercentualDeLucro } from '@/lib/estoque/preco'
import { comoPercentual, formatarReal } from '@/lib/moeda'
import { plural } from '@/lib/plural'

// O nome ocupa a linha inteira e os cinco números ficam numa grade logo abaixo.
// Seis colunas lado a lado não cabem, e o app é uma coluna de celular mesmo em
// tela larga, então não há variante por largura de janela.
const COLUNAS = 'grid grid-cols-[minmax(0,0.6fr)_repeat(4,minmax(0,1fr))] gap-x-2'

// Imposto por fora das linhas cuja nota não traz o ICMS. Toda nota da loja vem
// com 12% de ICMS, e o imposto por fora é o que falta para a alíquota interna da
// Paraíba (20% − 12% = 8%), a mesma conta que a nota com ICMS faz. Derivar da
// constante faz o valor acompanhar se a alíquota da Paraíba mudar.
// O campo para digitar outro valor está comentado mais abaixo (junto
// com o estado `impostoManual`) e o aviso de nota sem ICMS está desligado por
// `semAviso`; para trazê-los de volta, descomente os trechos marcados, passe
// `impostoManual` no lugar desta constante ao `simularNota` e tire o `semAviso`.
const ICMS_DAS_NOTAS_DA_LOJA = 12
const IMPOSTO_SEM_ICMS = ALIQUOTA_INTERNA_PB - ICMS_DAS_NOTAS_DA_LOJA

type Celula = { texto: string; sub?: string; classe?: string }

const real = (v: number | null) => (v === null ? '—' : formatarReal(v))

// O preço é o resultado que a pessoa procura e o lucro é dinheiro entrando
// (verde, como no resto do app); lucro negativo acontece com markup baixo,
// porque o preço descarta os centavos antes de subir para o múltiplo de 5.
const CLASSE_PRECO = 'font-semibold text-ouro-claro'
const classeLucro = (lucro: number | null) =>
  lucro === null ? '' : lucro < 0 ? 'text-erro' : 'text-ok'

// O topo do app é sticky e mede 55 px: o cabeçalho das colunas gruda logo abaixo
// dele para os rótulos não sumirem quando a nota tem dezenas de linhas.
const ALTURA_DO_TOPO = 'top-[55px]'

function Linha({ nome, celulas, total }: { nome: string; celulas: Celula[]; total?: boolean }) {
  return (
    <div
      role="row"
      className={`${COLUNAS} items-baseline border-t border-fio px-3.5 py-2.5 text-[12px] ${total ? 'rounded-b-[17px] bg-sup2 font-bold' : ''}`}
    >
      <div role="rowheader" className="col-span-5 mb-1 break-words text-[13.5px] font-semibold">
        {nome}
      </div>
      {celulas.map((c, i) => (
        <div role="cell" key={i} className={`text-right tabular-nums ${c.classe ?? ''}`}>
          {c.texto}
          {c.sub && <div className="text-[10.5px] font-normal text-txt3">{c.sub}</div>}
        </div>
      ))}
    </div>
  )
}

function LucroSobre({ rotulo, percentual }: { rotulo: string; percentual: PercentualDeLucro }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13.5px]">{rotulo}</div>
        {percentual.minimo !== percentual.maximo && (
          <div className="text-[11.5px] text-txt3">
            de {percentual.minimo}% a {percentual.maximo}% por peça
          </div>
        )}
      </div>
      <div className="shrink-0 text-[22px] font-bold tabular-nums text-ouro-claro">≈ {percentual.medio}%</div>
    </div>
  )
}

export default function PaginaSimular() {
  const router = useRouter()
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [nota, setNota] = useState<NotaParaSimular | null>(null)
  const [markup, setMarkup] = useState('')
  // const [impostoManual, setImpostoManual] = useState('')
  // A leitura roda numa server action que morre no limite de tempo do Netlify:
  // com a IA lendo um PDF difícil, "verifique a conexão" mandaria procurar o
  // problema no lugar errado.
  const leitura = useEnvio(
    'A leitura não voltou do servidor — a conexão caiu ou passou do tempo limite. Tente de novo.',
  )

  const simulacao = useMemo(
    () => (nota ? simularNota(nota.linhas, markup, String(IMPOSTO_SEM_ICMS)) : null),
    [nota, markup],
  )

  async function ler() {
    if (!arquivo) return

    const fd = new FormData()
    fd.append('arquivo', arquivo)
    const r = await leitura.enviar(() => lerNotaParaSimulacao(fd))
    if (!r) return

    if (!r.nota) {
      leitura.setErro('Não foi possível ler a nota.')
      return
    }
    setNota(r.nota)
  }

  function trocarNota() {
    setNota(null)
    setArquivo(null)
    setMarkup('')
    // setImpostoManual('')
    leitura.setErro(null)
  }

  if (!nota || !simulacao) {
    return (
      <div className="tela-app">
        <Topo titulo="Simular preços" aoVoltar={() => router.push('/mais')} />
        <div className="corpo">
          <label className="solta cursor-pointer block">
            <input
              type="file"
              accept="application/pdf,text/xml,application/xml,.pdf,.xml"
              hidden
              onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
            />
            <span className="glifo text-[32px] text-txt3 inline-flex">
              <IconeDocumento width={32} height={32} />
            </span>
            <div className="font-bold text-txt mt-2.5 text-[16.5px]">Anexar PDF ou XML da nota</div>
            <div className="text-[13.5px] mt-[3px]">Só simula: nada é lançado no estoque</div>
          </label>

          {arquivo && (
            <div className="cartao lista">
              <div className="linha">
                <div className="info">
                  <div className="nome">{arquivo.name}</div>
                </div>
                <span className="chip ok">pronto</span>
              </div>
            </div>
          )}

          {leitura.erro && <AvisoErro mensagem={leitura.erro} />}

          <button className="botao" disabled={!arquivo || leitura.enviando} onClick={ler}>
            {leitura.enviando ? 'Lendo…' : arquivo ? 'Ler a nota' : 'Anexe a nota'}
          </button>
        </div>
      </div>
    )
  }

  const { linhas, impostos, total, lucroPercentual } = simulacao
  // const precisaImposto = nota.linhas.some((l) => antecipacaoIcms(l.icmsPercentual) === null)
  const rotuloImposto = impostos.length === 1 ? `Com ${comoPercentual(impostos[0])}%` : 'Com imposto'
  const cabecalho = ['Qtd', 'Nota', rotuloImposto, 'Preço', 'Lucro por peça']

  return (
    <div className="tela-app">
      <Topo titulo="Simular preços" aoVoltar={() => router.push('/mais')} />
      <div className="corpo">
        {nota.viaIa && (
          <Aviso tom="ouro">Layout desconhecido — a leitura foi feita por IA. Confira com atenção.</Aviso>
        )}

        <div className="cartao flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate font-bold text-[16.5px]">{nota.emitente ?? 'Nota lida'}</div>
            <div className="mt-0.5 truncate text-[12.5px] text-txt3">
              {plural(total.quantidade, 'peça')} · {arquivo?.name}
            </div>
          </div>
          {/* `.botao` vem com width 100%: sem `w-auto` ele ocupa o cartão inteiro e espreme o nome a zero. */}
          <button className="botao vazado menor w-auto shrink-0 px-4" onClick={trocarNota}>
            Trocar nota
          </button>
        </div>

        <div className="cartao flex flex-col gap-2">
          <ImpostoDaNota icms={nota.linhas.map((l) => l.icmsPercentual)} semAviso />

          {/* Campo de imposto por fora, retirado a pedido (ver IMPOSTO_SEM_ICMS). Para voltar: descomentar
              este bloco, trocar o `div` do Markup por `<div className={precisaImposto ? 'grid grid-cols-2 gap-2' : ''}>`
              envolvendo os dois campos, e reimportar `antecipacaoIcms` de '@/lib/estoque/preco'.
          {precisaImposto && (
            <div className="campo">
              <label>Imposto por fora %</label>
              <input
                className="entrada text-center"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={impostoManual}
                onChange={(e) => setImpostoManual(e.target.value)}
                placeholder="0"
              />
            </div>
          )}
          */}
          <div className="campo">
            <label>Markup %</label>
            <input
              className="entrada text-center"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={markup}
              onChange={(e) => setMarkup(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="text-xs text-txt3">
            {markup.trim() === ''
              ? 'Digite o markup para ver os preços.'
              : `Custo + imposto, com ${comoPercentual(percentual(markup))}% de markup, arredondado para múltiplo de 5.`}
          </div>
        </div>

        {/* Sem `.lista`: o `overflow: hidden` dela impede o cabeçalho de grudar. */}
        <div role="table" className="cartao p-0">
          <div
            role="row"
            className={`${COLUNAS} sticky ${ALTURA_DO_TOPO} z-[4] items-end rounded-t-[17px] bg-sup px-3.5 py-2 text-right text-[10.5px] font-semibold leading-tight text-txt3`}
          >
            {cabecalho.map((titulo) => (
              <div role="columnheader" key={titulo}>{titulo}</div>
            ))}
          </div>

          {linhas.map((l) => (
            <Linha
              key={l.chave}
              nome={l.nome}
              celulas={[
                { texto: String(l.quantidade) },
                { texto: formatarReal(l.custo) },
                {
                  texto: real(l.comImposto),
                  sub: impostos.length > 1 && l.imposto !== null ? `${comoPercentual(l.imposto)}%` : undefined,
                },
                { texto: real(l.preco), classe: CLASSE_PRECO },
                { texto: real(l.lucro), classe: classeLucro(l.lucro) },
              ]}
            />
          ))}

          <Linha
            total
            nome="Nota inteira"
            celulas={[
              { texto: String(total.quantidade) },
              { texto: formatarReal(total.nota) },
              { texto: real(total.comImposto) },
              { texto: real(total.preco), classe: CLASSE_PRECO },
              { texto: real(total.lucro), classe: classeLucro(total.lucro) },
            ]}
          />
        </div>

        {lucroPercentual && (
          <div className="cartao flex flex-col gap-3">
            <h4 className="!mb-0">Lucro por peça, aproximado</h4>
            <LucroSobre rotulo="Sobre o custo com imposto" percentual={lucroPercentual.sobreCusto} />
            <LucroSobre rotulo="Sobre o preço de etiqueta" percentual={lucroPercentual.sobrePreco} />
            <div className="text-xs text-txt3">
              O intervalo vem do arredondamento: cada peça rende um pouco acima ou abaixo da média.
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
