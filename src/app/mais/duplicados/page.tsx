'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import {
  listarMarcas, listarTipos, fundirMarcas, fundirTipos,
} from '@/actions/catalogo'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo } from '@/lib/cache/invalidar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

export default function PaginaDuplicados() {
  const router = useRouter()
  const { data: marcas = [], isLoading: carregandoMarcas, error: erroMarcas } =
    useSWR(chaves.catalogoMarcas(), listarMarcas)
  const { data: tipos = [], isLoading: carregandoTipos, error: erroTipos } =
    useSWR(chaves.catalogoTipos(), listarTipos)

  const carregando = carregandoMarcas || carregandoTipos
  // Mesmo encadeamento que /estoque usa (page.tsx:37): o primeiro erro ganha.
  const erroCarregamento = erroMarcas ?? erroTipos

  async function recarregar() {
    await invalidarCatalogo()
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Juntar duplicados</span>
      </div>
      <div className="corpo">
        <div className="aviso atencao">
          <span className="icone">!</span>
          <span>
            Use quando um cadastro escapou duplicado. Juntar é <strong className="inline">definitivo</strong> —
            confira antes.
          </span>
        </div>

        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando ? (
          <Carregando />
        ) : (
          <>
            <Fundir titulo="Fundir marcas duplicadas" itens={marcas} onFundir={fundirMarcas} onFundido={recarregar} />
            <Fundir titulo="Fundir tipos duplicados" itens={tipos} onFundir={fundirTipos} onFundido={recarregar} />
          </>
        )}
      </div>
    </div>
  )
}

function Fundir({
  titulo,
  itens,
  onFundir,
  onFundido,
}: {
  titulo: string
  itens: { id: string; nome: string }[]
  onFundir: (origemId: string, destinoId: string) => Promise<{ erro?: string }>
  onFundido: () => Promise<void>
}) {
  const [origem, setOrigem] = useState('')
  const [destino, setDestino] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const nomeOrigem = itens.find((i) => i.id === origem)?.nome
  const nomeDestino = itens.find((i) => i.id === destino)?.nome

  async function executar() {
    setEnviando(true)
    setErro(null)
    const r = await onFundir(origem, destino)
    setEnviando(false)
    if (r.erro) {
      setErro(r.erro)
      return
    }
    setOrigem('')
    setDestino('')
    setConfirmando(false)
    await onFundido()
  }

  return (
    <div className="cartao flex flex-col gap-2.5">
      <h4>{titulo}</h4>

      <div className="dupla">
        <div className="campo">
          <label>Apagar</label>
          <select
            className="entrada"
            value={origem}
            onChange={(e) => {
              setOrigem(e.target.value)
              setConfirmando(false)
            }}
          >
            <option value="">Escolha…</option>
            {itens.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="campo">
          <label>Manter</label>
          <select
            className="entrada"
            value={destino}
            onChange={(e) => {
              setDestino(e.target.value)
              setConfirmando(false)
            }}
          >
            <option value="">Escolha…</option>
            {itens.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome}
              </option>
            ))}
          </select>
        </div>
      </div>

      {origem && destino && origem !== destino && !confirmando && (
        <button className="botao vazado menor" onClick={() => setConfirmando(true)}>
          Fundir
        </button>
      )}

      {confirmando && (
        <div className="aviso erro flex-col gap-[9px]">
          <span>
            Todo o estoque de <strong className="inline">{nomeOrigem}</strong> passa para{' '}
            <strong className="inline">{nomeDestino}</strong>, e <strong className="inline">{nomeOrigem}</strong>{' '}
            deixa de existir. Isso não tem desfazer.
          </span>
          <div className="flex gap-[9px]">
            <button className="botao menor flex-1" disabled={enviando} onClick={executar}>
              {enviando ? 'Fundindo…' : 'Confirmar fusão'}
            </button>
            <button className="botao vazado menor flex-1" disabled={enviando} onClick={() => setConfirmando(false)}>
              Cancelar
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
    </div>
  )
}
