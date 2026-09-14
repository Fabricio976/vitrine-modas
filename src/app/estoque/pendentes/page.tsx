'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarEstoque } from '@/lib/cache/invalidar'
import { TAMANHOS_LETRA } from '@/lib/tamanhos'
import { listarEstoque, distribuirTamanhos, type LinhaEstoque } from '@/actions/estoque'
import { formatarReal } from '@/lib/formatar'
import { Topo } from '@/components/Topo'
import { EstadoDados } from '@/components/EstadoDados'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { plural } from '@/lib/plural'

// Os três botões da grade são `all: unset` com o mesmo estado visual de
// desabilitado — o objeto sair daqui evita que um deles fique com outra
// opacidade quando o teto de peças é atingido.
function botaoNu(desabilitado: boolean, extra: React.CSSProperties): React.CSSProperties {
  return {
    all: 'unset',
    cursor: desabilitado ? 'default' : 'pointer',
    opacity: desabilitado ? 0.3 : 1,
    ...extra,
  }
}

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
      <Topo titulo="Tamanhos pendentes" aoVoltar={() => router.push('/estoque')} />
      <div className="corpo">
        <EstadoDados erro={erroCarregamento} carregando={carregando}>
        {pendentes.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Nada pendente</div>
          </div>
        ) : (
          <>
            <Aviso tom="atencao">
              <strong>{plural(pendentes.length, 'item esperando', 'itens esperando')} tamanho</strong>
              Vieram em grade sortida. Enquanto não resolver, não aparecem na venda por tamanho.
            </Aviso>
            {pendentes.map((item) => (
              <CartaoDistribuir key={item.id} item={item} onResolvido={invalidarEstoque} />
            ))}
          </>
        )}
        </EstadoDados>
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
        {plural(item.saldo, 'peça')} sem tamanho definido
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
                style={botaoNu(noTeto, { fontSize: 13, fontWeight: 700 })}
              >
                {t}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`Tirar uma peça ${t}`}
                  onClick={() => ajustar(t, -1)}
                  disabled={qtd === 0}
                  style={botaoNu(qtd === 0, { fontSize: 15, lineHeight: 1, padding: '2px 6px' })}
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
                  style={botaoNu(noTeto, { fontSize: 15, lineHeight: 1, padding: '2px 6px' })}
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
      {erro && <AvisoErro mensagem={erro} />}
      <button className="botao" disabled={salvando || distribuido === 0} onClick={salvar}>
        {salvando ? 'Salvando…' : 'Salvar distribuição'}
      </button>
    </div>
  )
}
