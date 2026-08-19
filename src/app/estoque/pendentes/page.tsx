'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarEstoque } from '@/lib/cache/invalidar'
import { TAMANHOS_LETRA } from '@/lib/tamanhos'
import { listarEstoque, distribuirTamanhos, type LinhaEstoque } from '@/actions/estoque'

function formatarReal(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function PaginaPendentes() {
  const router = useRouter()
  
  const { data: pendentes = [], isLoading: carregando } = useSWR(
    chaves.estoquePendentes(),
    async () => {
      const lista = await listarEstoque({ incluirZerados: false })
      return lista.filter((l) => l.pendenteTamanho)
    }
  )

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/estoque')}>
          ‹
        </button>
        <span className="titulo">Tamanhos pendentes</span>
      </div>
      <div className="corpo">
        {carregando ? (
          <div className="miolo-vazio">
            <div className="destaque">Carregando…</div>
          </div>
        ) : pendentes.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nada pendente</div>
          </div>
        ) : (
          <>
            <div className="aviso atencao">
              <span className="icone">!</span>
              <span>
                <strong>
                  {pendentes.length} {pendentes.length === 1 ? 'item esperando' : 'itens esperando'} tamanho
                </strong>
                Vieram em grade sortida. Enquanto não resolver, não aparecem na venda por tamanho.
              </span>
            </div>
            {pendentes.map((item) => (
              <CartaoDistribuir key={item.id} item={item} onResolvido={invalidarEstoque} />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function CartaoDistribuir({ item, onResolvido }: { item: LinhaEstoque; onResolvido: () => void }) {
  const [quantidades, setQuantidades] = useState<Record<string, string>>({})
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const distribuido = Object.values(quantidades).reduce((s, q) => s + (Number(q) || 0), 0)

  async function salvar() {
    setErro(null)
    if (distribuido !== item.saldo) {
      setErro(`A soma precisa fechar em ${item.saldo}.`)
      return
    }
    setSalvando(true)
    const r = await distribuirTamanhos(
      item.id,
      Object.entries(quantidades)
        .map(([tamanho, q]) => ({ tamanho, quantidade: Number(q) || 0 }))
        .filter((d) => d.quantidade > 0),
    )
    setSalvando(false)
    if (r.erro) {
      setErro(r.erro)
      return
    }
    setQuantidades({})
    onResolvido()
  }

  return (
    <div className="cartao">
      <div style={{ fontWeight: 700, fontSize: 15.5 }}>
        {item.tipo} {item.marca} · R$ {formatarReal(item.preco)}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--txt3)', margin: '3px 0 13px' }}>
        {item.saldo} peça{item.saldo === 1 ? '' : 's'} sem tamanho definido
      </div>
      <div className="quadra">
        {TAMANHOS_LETRA.map((t) => (
          <input
            key={t}
            className="entrada"
            style={{ padding: '11px 8px', textAlign: 'center', fontSize: 12.5 }}
            inputMode="numeric"
            placeholder={t}
            value={quantidades[t] ?? ''}
            onChange={(e) => setQuantidades((q) => ({ ...q, [t]: e.target.value.replace(/\D/g, '') }))}
          />
        ))}
      </div>
      <div className="total" style={{ margin: '13px 0' }}>
        <span className="rotulo">Distribuídas</span>
        <span className="num" style={{ color: distribuido > item.saldo ? 'var(--erro)' : undefined }}>
          {distribuido} de {item.saldo}
        </span>
      </div>
      {erro && (
        <div className="aviso erro">
          <span className="icone">!</span>
          <span>{erro}</span>
        </div>
      )}
      <button className="botao" disabled={salvando || distribuido === 0} onClick={salvar}>
        {salvando ? 'Salvando…' : 'Salvar distribuição'}
      </button>
    </div>
  )
}
