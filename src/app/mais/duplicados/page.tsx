'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import {
  listarMarcas, listarTipos, fundirMarcas, fundirTipos,
} from '@/actions/catalogo'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo } from '@/lib/cache/invalidar'
import { Topo } from '@/components/Topo'
import { EstadoDados } from '@/components/EstadoDados'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { ConfirmacaoDestrutiva } from '@/components/ConfirmacaoDestrutiva'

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
      <Topo titulo="Juntar duplicados" aoVoltar={() => router.push('/mais')} />
      <div className="corpo">
        <Aviso tom="atencao">
          Use quando um cadastro escapou duplicado. Juntar é <strong className="inline">definitivo</strong> —
          confira antes.
        </Aviso>

        <EstadoDados erro={erroCarregamento} carregando={carregando}>
          <Fundir titulo="Fundir marcas duplicadas" itens={marcas} onFundir={fundirMarcas} onFundido={recarregar} />
          <Fundir titulo="Fundir tipos duplicados" itens={tipos} onFundir={fundirTipos} onFundido={recarregar} />
        </EstadoDados>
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
        <ConfirmacaoDestrutiva
          rotuloConfirmar="Confirmar fusão"
          rotuloEmAndamento="Fundindo…"
          emAndamento={enviando}
          aoConfirmar={executar}
          aoCancelar={() => setConfirmando(false)}
        >
          Todo o estoque de <strong className="inline">{nomeOrigem}</strong> passa para{' '}
          <strong className="inline">{nomeDestino}</strong>, e <strong className="inline">{nomeOrigem}</strong>{' '}
          deixa de existir. Isso não tem desfazer.
        </ConfirmacaoDestrutiva>
      )}

      {erro && <AvisoErro mensagem={erro} />}
    </div>
  )
}
