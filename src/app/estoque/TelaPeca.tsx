'use client'

import { useState } from 'react'
import { AvisoErro } from '@/components/AvisoErro'
import { Topo } from '@/components/Topo'
import { CampoComSugestoes } from '@/components/CampoComSugestoes'
import { SugestaoMarca } from '@/components/SugestaoMarca'
import { ConfirmacaoDestrutiva } from '@/components/ConfirmacaoDestrutiva'
import { Contador } from '@/components/Contador'
import { formatarReal } from '@/lib/formatar'
import { plural, flexionar } from '@/lib/plural'
import { acharColisao } from '@/lib/estoque/colisao'
import { resolverMarca, resolverTipo } from '@/lib/estoque/resolver-cadastro'
import type { Peca } from '@/lib/estoque/agrupar-pecas'
import {
  ajustarSaldos, editarPeca, excluirPeca, type LinhaEstoque,
} from '@/actions/estoque'
import type { Marca, TipoPeca } from '@/actions/catalogo'
import { invalidarEstoque } from '@/lib/cache/invalidar'

/** Tela da peça: sizes, saldo em bloco, cadastro em bloco, códigos e exclusão. */
export function TelaPeca({
  peca,
  marcas,
  tipos,
  itens,
  onVoltar,
  onSalvo,
  onAbrirTamanho,
  onMarcaCriada,
  onTipoCriado,
}: {
  peca: Peca
  marcas: Marca[]
  tipos: TipoPeca[]
  itens: LinhaEstoque[]
  onVoltar: () => void
  onSalvo: () => void
  onAbrirTamanho: (item: LinhaEstoque) => void
  onMarcaCriada: () => void
  onTipoCriado: () => void
}) {
  // ===== bloco 1: saldo por tamanho, salvo em bloco =====
  const [saldos, setSaldos] = useState<Record<string, number>>(
    () => Object.fromEntries(peca.itens.map((i) => [i.id, i.saldo])),
  )
  const [erroSaldo, setErroSaldo] = useState<string | null>(null)
  const [salvandoSaldo, setSalvandoSaldo] = useState(false)
  const [confirmandoSaida, setConfirmandoSaida] = useState(false)

  const mudou = peca.itens.filter((i) => saldos[i.id] !== i.saldo)
  const vaoSair = mudou.filter((i) => saldos[i.id] === 0)

  async function salvarSaldos() {
    setErroSaldo(null)
    setSalvandoSaldo(true)
    const resultado = await ajustarSaldos(mudou.map((i) => ({ itemId: i.id, novoSaldo: saldos[i.id] })))
    setSalvandoSaldo(false)
    if (resultado.erro) { setErroSaldo(resultado.erro); return }
    invalidarEstoque()
    onSalvo()
  }

  function aoClicarSalvarSaldos() {
    if (vaoSair.length > 0 && !confirmandoSaida) {
      setConfirmandoSaida(true)
      return
    }
    salvarSaldos()
  }

  // ===== bloco 2: corrigir cadastro da peça inteira =====
  const [marcaTexto, setMarcaTexto] = useState(peca.marca)
  const [tipoTexto, setTipoTexto] = useState(peca.tipo)
  const [preco, setPreco] = useState(peca.preco.toFixed(2))
  const [sugestaoMarca, setSugestaoMarca] = useState<Marca | null>(null)
  const [erroCadastro, setErroCadastro] = useState<string | null>(null)
  const [salvandoCadastro, setSalvandoCadastro] = useState(false)
  const [colisoes, setColisoes] = useState<LinhaEstoque[]>([])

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

    // Fundir é irreversível, então avisa enquanto dá para ver a colisão. O
    // banco funde de qualquer jeito (editar_item_estoque, via editar_peca) —
    // recusar ali recriaria o beco sem saída que a Task 5 consertou.
    if (!opts?.confirmouFusao) {
      const encontradas = peca.itens
        .map((item) => acharColisao(itens, {
          marcaId, tipo: tipoTexto.trim(), tamanho: item.tamanho,
          preco: precoNum, ignorarId: item.id,
        }))
        .filter((c): c is LinhaEstoque => c !== null)

      if (encontradas.length > 0) {
        setSalvandoCadastro(false)
        setColisoes(encontradas)
        return
      }
    }
    setColisoes([])

    const resultado = await editarPeca({
      itemIds: peca.itens.map((i) => i.id),
      marcaId,
      tipoId: tipo.tipo.id,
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

  // ===== bloco 3: excluir a peça inteira =====
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [erroExclusao, setErroExclusao] = useState<string | null>(null)

  async function excluir() {
    setErroExclusao(null)
    setExcluindo(true)
    const resultado = await excluirPeca(peca.itens.map((i) => i.id))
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
      <Topo titulo={`${peca.tipo}${peca.modelo ? ` ${peca.modelo}` : ''}`} aoVoltar={onVoltar} />
      <div className="corpo">
        <div className="cartao">
          <div className="text-[16.5px] font-bold tracking-[-0.01em]">
            {peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''} {peca.marca}
          </div>
          <div className="text-txt3 text-[13.5px] mt-0.5">
            R$ {formatarReal(peca.preco)} · {plural(peca.saldo, 'peça')}
          </div>
        </div>

        <div className="cartao flex flex-col gap-2.5">
          <h4>Quantas tem de verdade na arara?</h4>
          {peca.itens.map((item) => (
            <div key={item.id} className="linha">
              <button type="button" className="nome flex-1 text-left" onClick={() => onAbrirTamanho(item)}>
                {item.pendenteTamanho ? 'sem tamanho' : item.tamanho}
              </button>
              <Contador
                valor={saldos[item.id]}
                minimo={0}
                onMudar={(v) => {
                  setSaldos((s) => ({ ...s, [item.id]: v }))
                  // Qualquer mudança invalida uma confirmação pendente: sem
                  // isso, desfazer o zero de um tamanho deixava o aviso preso
                  // na tela com a lista de tamanhos vazia.
                  setConfirmandoSaida(false)
                }}
              />
            </div>
          ))}

          {erroSaldo && <AvisoErro mensagem={erroSaldo} />}

          {confirmandoSaida && (
            <ConfirmacaoDestrutiva
              tom="atencao"
              rotuloConfirmar="Salvar assim"
              rotuloEmAndamento="Salvando…"
              emAndamento={salvandoSaldo}
              aoConfirmar={salvarSaldos}
              aoCancelar={() => setConfirmandoSaida(false)}
            >
              {vaoSair.map((i) => i.tamanho ?? 'sem tamanho').join(', ')}{' '}
              {flexionar(vaoSair.length, 'fica', 'ficam')} sem nenhuma peça e{' '}
              {flexionar(vaoSair.length, 'sai', 'saem')} do cadastro.
            </ConfirmacaoDestrutiva>
          )}

          {!confirmandoSaida && (
            <button
              className="botao"
              disabled={salvandoSaldo || mudou.length === 0}
              onClick={aoClicarSalvarSaldos}
            >
              {salvandoSaldo ? 'Salvando…' : 'Salvar correção de saldo'}
            </button>
          )}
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

          {erroCadastro && <AvisoErro mensagem={erroCadastro} />}

          {colisoes.length > 0 && (
            <ConfirmacaoDestrutiva
              tom="atencao"
              rotuloConfirmar="Juntar"
              rotuloEmAndamento="Juntando…"
              emAndamento={salvandoCadastro}
              aoConfirmar={() => salvarCadastro({ confirmouFusao: true })}
              aoCancelar={() => setColisoes([])}
            >
              Já existe {colisoes.map((c) => `${c.tamanho ?? 'sem tamanho'} (${plural(c.saldo, 'peça')})`).join(', ')}{' '}
              nesse preço. Juntar com a peça atual?
            </ConfirmacaoDestrutiva>
          )}

          <button className="botao" disabled={salvandoCadastro} onClick={() => salvarCadastro()}>
            {salvandoCadastro ? 'Salvando…' : 'Salvar alterações'}
          </button>
        </div>

        {peca.codigos.length > 0 && (
          <div className="cartao">
            <h4>Códigos</h4>
            {peca.codigos.map((codigo) => (
              <div key={codigo} className="linha">
                <span className="nome">{codigo}</span>
                <span className="sub">
                  {peca.itens.filter((i) => i.codigos.includes(codigo)).map((i) => i.tamanho ?? '—').join(', ')}
                </span>
              </div>
            ))}
          </div>
        )}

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
              rodape={erroExclusao && <AvisoErro mensagem={erroExclusao} />}
            >
              A peça <strong className="inline">{peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''} {peca.marca}</strong> some
              do cadastro — {plural(peca.itens.length, 'tamanho')}{' '}
              ({peca.itens.map((i) => i.tamanho ?? 'sem tamanho').join(', ')})
              {peca.saldo > 0 ? ` — e o saldo de ${plural(peca.saldo, 'peça')} é zerado` : ''}.
              Isso não tem desfazer.
            </ConfirmacaoDestrutiva>
          )}
        </div>
      </div>
    </div>
  )
}
