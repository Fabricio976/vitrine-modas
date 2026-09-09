'use client'

import { useState } from 'react'
import { IconeSetaEsquerda } from '@/components/Icones'
import { AvisoErro } from '@/components/AvisoErro'
import { CampoComSugestoes } from '@/components/CampoComSugestoes'
import { Contador } from '@/components/Contador'
import { normalizar } from '@/lib/texto'
import { formatarReal } from '@/lib/formatar'
import { acharColisao } from '@/lib/estoque/colisao'
import type { Peca } from '@/lib/estoque/agrupar-pecas'
import {
  ajustarSaldos, editarPeca, excluirPeca, type LinhaEstoque,
} from '@/actions/estoque'
import { criarMarca, acharOuCriarTipo, type Marca, type TipoPeca } from '@/actions/catalogo'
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

    // Fundir é irreversível, então avisa enquanto dá para ver a colisão. O
    // banco funde de qualquer jeito (editar_item_estoque, via editar_peca) —
    // recusar ali recriaria o beco sem saída que a Task 5 consertou.
    if (!opts?.confirmouFusao) {
      const encontradas = peca.itens
        .map((item) => acharColisao(itens, {
          marcaId: marcaId!, tipo: tipoTexto.trim(), tamanho: item.tamanho,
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
      tipoId: respTipo.tipo.id,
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
      <div className="topo">
        <button className="voltar" onClick={onVoltar}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">{peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''}</span>
      </div>
      <div className="corpo">
        <div className="cartao">
          <div className="text-[16.5px] font-bold tracking-[-0.01em]">
            {peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''} {peca.marca}
          </div>
          <div className="text-txt3 text-[13.5px] mt-0.5">
            R$ {formatarReal(peca.preco)} · {peca.saldo} peça{peca.saldo === 1 ? '' : 's'}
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
            <div className="aviso atencao flex-col gap-[9px]">
              <span>
                {vaoSair.map((i) => i.tamanho ?? 'sem tamanho').join(', ')}{' '}
                fica{vaoSair.length === 1 ? '' : 'm'} sem nenhuma peça e {vaoSair.length === 1 ? 'sai' : 'saem'} do cadastro.
              </span>
              <div className="flex gap-[9px]">
                <button className="botao menor flex-1" disabled={salvandoSaldo} onClick={salvarSaldos}>
                  {salvandoSaldo ? 'Salvando…' : 'Salvar assim'}
                </button>
                <button className="botao vazado menor flex-1" onClick={() => setConfirmandoSaida(false)}>
                  Cancelar
                </button>
              </div>
            </div>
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
            <div className="aviso atencao flex-col gap-[9px]">
              <span>
                Já existe {colisoes.map((c) => `${c.tamanho ?? 'sem tamanho'} (${c.saldo} peça${c.saldo === 1 ? '' : 's'})`).join(', ')}{' '}
                nesse preço. Juntar com a peça atual?
              </span>
              <div className="flex gap-[9px]">
                <button
                  className="botao menor flex-1"
                  disabled={salvandoCadastro}
                  onClick={() => salvarCadastro({ confirmouFusao: true })}
                >
                  Juntar
                </button>
                <button className="botao vazado menor flex-1" onClick={() => setColisoes([])}>
                  Cancelar
                </button>
              </div>
            </div>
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
            <div className="aviso erro flex-col gap-[9px]">
              <span>
                A peça <strong className="inline">{peca.tipo}{peca.modelo ? ` ${peca.modelo}` : ''} {peca.marca}</strong> some
                do cadastro — {peca.itens.length} tamanho{peca.itens.length === 1 ? '' : 's'}{' '}
                ({peca.itens.map((i) => i.tamanho ?? 'sem tamanho').join(', ')})
                {peca.saldo > 0 ? ` — e o saldo de ${peca.saldo} peça${peca.saldo === 1 ? '' : 's'} é zerado` : ''}.
                Isso não tem desfazer.
              </span>
              {erroExclusao && <AvisoErro mensagem={erroExclusao} />}
              <div className="flex gap-[9px]">
                <button className="botao menor flex-1" disabled={excluindo} onClick={excluir}>
                  {excluindo ? 'Excluindo…' : 'Confirmar exclusão'}
                </button>
                <button className="botao vazado menor flex-1" onClick={() => setConfirmandoExclusao(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
