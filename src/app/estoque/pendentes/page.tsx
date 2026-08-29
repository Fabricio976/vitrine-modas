'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarEstoque } from '@/lib/cache/invalidar'
import { TAMANHOS_LETRA } from '@/lib/tamanhos'
import { listarEstoque, distribuirTamanhos, type LinhaEstoque } from '@/actions/estoque'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

export default function PaginaPendentes() {
  const router = useRouter()
  
  const { data: pendentes = [], isLoading: carregando, error: erroCarregamento } = useSWR(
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
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Tamanhos pendentes</span>
      </div>
      <div className="corpo">
        {erroCarregamento ? (
          <AvisoErro mensagem={erroCarregamento.message} />
        ) : carregando ? (
          <Carregando />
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
  const [quantidades, setQuantidades] = useState<Record<string, number>>({})
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const distribuido = Object.values(quantidades).reduce((s, q) => s + q, 0)

  function ajustar(tamanho: string, delta: number) {
    setQuantidades((q) => {
      const atual = q[tamanho] ?? 0
      const distribuidoAtual = Object.values(q).reduce((s, v) => s + v, 0)
      // Nunca deixa somar mais peças do que a linha pendente tem, sem isso
      // distribui mais tamanhos do que a quantidade real que chegou
      if (delta > 0 && distribuidoAtual >= item.saldo) return q
      const proximo = Math.max(0, atual + delta)
      if (proximo === 0) {
        const resto = { ...q }
        delete resto[tamanho]
        return resto
      }
      return { ...q, [tamanho]: proximo }
    })
  }

  async function salvar() {
    setErro(null)
    if (distribuido !== item.saldo) {
      setErro(`A soma precisa fechar em ${item.saldo}.`)
      return
    }
    setSalvando(true)
    const r = await distribuirTamanhos(
      item.id,
      Object.entries(quantidades).map(([tamanho, quantidade]) => ({ tamanho, quantidade })),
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
      <div className="font-bold text-[15.5px]">
        {item.tipo} {item.marca} · R$ {formatarReal(item.preco)}
      </div>
      <div className="text-[12.5px] text-txt3 mx-0 mt-[3px] mb-[13px]">
        {item.saldo} peça{item.saldo === 1 ? '' : 's'} sem tamanho definido
      </div>
      <div className="quadra">
        {TAMANHOS_LETRA.map((t) => {
          const qtd = quantidades[t] ?? 0
          const noTeto = distribuido >= item.saldo
          return (
            <div
              key={t}
              className={`opcao centro${qtd > 0 ? ' escolhida' : ''} flex-col gap-1.5 px-1.5 py-2.5`}
            >
              <button
                type="button"
                onClick={() => ajustar(t, 1)}
                disabled={noTeto}
                style={{
                  all: 'unset', cursor: noTeto ? 'default' : 'pointer', opacity: noTeto ? 0.3 : 1,
                  fontSize: 13, fontWeight: 700,
                }}
              >
                {t}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`Tirar uma peça ${t}`}
                  onClick={() => ajustar(t, -1)}
                  disabled={qtd === 0}
                  style={{
                    all: 'unset', cursor: qtd === 0 ? 'default' : 'pointer', opacity: qtd === 0 ? 0.3 : 1,
                    fontSize: 15, lineHeight: 1, padding: '2px 6px',
                  }}
                >
                  −
                </button>
                <span className="min-w-[14px] text-center text-[13px] tabular-nums">
                  {qtd}
                </span>
                <button
                  type="button"
                  aria-label={`Adicionar uma peça ${t}`}
                  onClick={() => ajustar(t, 1)}
                  disabled={noTeto}
                  style={{
                    all: 'unset', cursor: noTeto ? 'default' : 'pointer', opacity: noTeto ? 0.3 : 1,
                    fontSize: 15, lineHeight: 1, padding: '2px 6px',
                  }}
                >
                  +
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="total my-[13px]">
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
