'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import Link from 'next/link'
import { Doca } from '@/components/Doca'
import { EstadoDados } from '@/components/EstadoDados'
import { Aviso } from '@/components/Aviso'
import { Topo } from '@/components/Topo'
import { plural } from '@/lib/plural'
import { listarDevedores } from '@/actions/fiado'
import { formatarReal } from '@/lib/formatar'

export default function PaginaFiado() {
  const { data: devedores = [], isLoading: carregando, error: erroCarregamento } = useSWR(chaves.fiadoDevedores(), listarDevedores)
  const [busca, setBusca] = useState('')

  const totalAReceber = devedores.reduce((acc, d) => acc + d.saldo, 0)
  const filtrados = devedores.filter((d) => d.nome.toLowerCase().includes(busca.toLowerCase()))

  return (
    <div className="tela-app">
      <Topo titulo="Fiado" direita={plural(devedores.length, 'pessoa')} />
      <div className="corpo comdoca">
        <Aviso tom="atencao">Não entra no caixa até ser pago. A lista vem da mais antiga para a mais nova.</Aviso>
        {!erroCarregamento && (
          <div className="heroi">
            <span className="rot">A receber</span>
            <span className="cifra">R$ {formatarReal(totalAReceber)}</span>
          </div>
        )}
        {!erroCarregamento && devedores.length > 0 && (
          <input
            className="entrada"
            placeholder="Buscar pelo nome"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        )}
        <EstadoDados erro={erroCarregamento} carregando={carregando}>
        {devedores.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Ninguém devendo</div>
          </div>
        ) : filtrados.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nada encontrado</div>
          </div>
        ) : (
          <>
            <div className="cartao lista">
              {filtrados.map((d) => (
                <Link key={d.id} href={`/mais/fiado/${d.id}`} className="linha-clicavel">
                  <div className="info">
                    <div className="nome">{d.nome}</div>
                    <div className="sub">
                      {d.desde ? `desde ${d.desde.slice(8, 10)}/${d.desde.slice(5, 7)} · ${plural(d.dias, 'dia')}` : ''}
                    </div>
                  </div>
                  <div className="valor">{formatarReal(d.saldo)}</div>
                </Link>
              ))}
            </div>
          </>
        )}
        </EstadoDados>
      </div>
      <Doca />
    </div>
  )
}
