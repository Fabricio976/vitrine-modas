'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarFiado, invalidarVendas } from '@/lib/cache/invalidar'
import { useParams, useRouter } from 'next/navigation'
import { extratoDoCliente, receberPagamento, listarDevedores, type FormaRecebimento } from '@/actions/fiado'
import { rotuloDaForma } from '@/lib/pagamentos'
import { formatarReal } from '@/lib/formatar'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { Topo } from '@/components/Topo'

export default function PaginaClienteFiado() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()

  const { data: devedores, isLoading: l1, error: erroDevedores } = useSWR(chaves.fiadoDevedores(), listarDevedores)
  const { data: extrato = [], isLoading: l2, error: erroExtrato } = useSWR(chaves.fiadoExtrato(id), () => extratoDoCliente(id))

  const cliente = devedores?.find((d) => d.id === id) ?? null
  const carregando = l1 || l2
  const erroCarregamento = erroDevedores ?? erroExtrato
  
  const [recebendo, setRecebendo] = useState(false)
  const [valor, setValor] = useState('')
  const [forma, setForma] = useState<FormaRecebimento>('avista')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function confirmarRecebimento() {
    setErro(null)
    const valorNum = Number(valor.replace(',', '.'))
    if (!valorNum || valorNum <= 0) {
      setErro('Digite quanto a pessoa está pagando.')
      return
    }
    setEnviando(true)
    const resultado = await receberPagamento(id, valorNum, forma, '')
    setEnviando(false)
    if (resultado.erro) {
      setErro(resultado.erro)
      return
    }
    setRecebendo(false)
    setValor('')
    invalidarFiado()
    // Desde 2026-09-14 receber fiado é o que transforma aquela venda em
    // receita, então isto mexe no "Vendido no mês" e no painel — não só no
    // saldo do cliente. Sem esta linha o dinheiro entra e a tela do dia
    // continua mostrando o valor velho até o cache expirar sozinho.
    invalidarVendas()
  }

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo justify-center">
          <Carregando />
        </div>
      </div>
    )
  }

  if (erroCarregamento) {
    return (
      <div className="tela-app">
        <Topo titulo="Erro" aoVoltar={() => router.push('/mais/fiado')} />
        <div className="corpo">
          <AvisoErro mensagem={erroCarregamento.message} />
        </div>
      </div>
    )
  }

  if (!cliente) {
    return (
      <div className="tela-app">
        <Topo titulo="Sem dívida" aoVoltar={() => router.push('/mais/fiado')} />
        <div className="corpo justify-center">
          <div className="miolo-vazio">
            <div className="destaque">Esta pessoa não deve nada</div>
          </div>
        </div>
      </div>
    )
  }

  if (recebendo) {
    return (
      <div className="tela-app">
        <Topo titulo="Receber pagamento" aoVoltar={() => setRecebendo(false)} />
        <div className="corpo">
          <div className="heroi">
            <span className="rot">Deve</span>
            <span className="cifra">R$ {formatarReal(cliente.saldo)}</span>
            <div className="apoio">{cliente.nome}</div>
          </div>
          <div className="campo">
            <label>Quanto está pagando</label>
            <div className="dupla">
              <input
                className="entrada"
                type="number"
                min={0}
                step="0.01"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                placeholder="0,00"
              />
              <button
                type="button"
                className="botao vazado menor"
                onClick={() => setValor(String(cliente.saldo))}
              >
                Tudo
              </button>
            </div>
          </div>
          <div className="passo">Em quê</div>
          <div className="opcoes duas">
            {(['avista', 'cartao'] as const).map((f) => (
              <button
                key={f}
                className={`opcao centro${forma === f ? ' escolhida' : ''}`}
                onClick={() => setForma(f)}
              >
                {rotuloDaForma(f)}
              </button>
            ))}
          </div>
          {erro && <AvisoErro mensagem={erro} />}
          <button className="botao" disabled={enviando} onClick={confirmarRecebimento}>
            {enviando ? 'Registrando…' : 'Confirmar pagamento'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="tela-app">
      <Topo titulo={cliente.nome} aoVoltar={() => router.push('/mais/fiado')} />
      <div className="corpo">
        <div className="heroi">
          <span className="rot">Saldo devedor</span>
          <span className="cifra">R$ {formatarReal(cliente.saldo)}</span>
          <div className="apoio">{cliente.telefone ?? 'sem telefone'}</div>
        </div>

        <div className="passo">Conta corrente</div>
        {extrato.length === 0 ? (
          <div className="miolo-vazio">
            <div className="destaque">Sem lançamentos</div>
          </div>
        ) : (
          <div className="cartao lista">
            {extrato.map((l, i) => (
              <div className="linha" key={i}>
                <div className="info">
                  <div className="nome">
                    {l.data.slice(8, 10)}/{l.data.slice(5, 7)} · {l.descricao}
                  </div>
                  <div className="sub">{l.detalhe}</div>
                </div>
                <div className={`valor${l.abate ? ' abate' : ''}`}>
                  {l.abate ? '− ' : '+ '}
                  {formatarReal(l.valor)}
                </div>
              </div>
            ))}
          </div>
        )}

        <button className="botao" onClick={() => setRecebendo(true)}>
          Receber pagamento
        </button>
      </div>
    </div>
  )
}
