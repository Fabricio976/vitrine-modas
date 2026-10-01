'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarFiado, invalidarVendas } from '@/lib/cache/invalidar'
import { useParams, useRouter } from 'next/navigation'
import { extratoDoCliente, receberPagamento, listarDevedores, type FormaRecebimento } from '@/actions/fiado'
import { rotuloDaForma } from '@/lib/venda/pagamentos'
import { formatarReal } from '@/lib/moeda'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'
import { Topo } from '@/components/Topo'
import { useEnvio } from '@/lib/useEnvio'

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
  const envio = useEnvio()

  async function confirmarRecebimento() {
    const valorNum = Number(valor.replace(',', '.'))
    if (!valorNum || valorNum <= 0) {
      envio.setErro('Digite quanto a pessoa está pagando.')
      return
    }
    const resultado = await envio.enviar(
      () => receberPagamento(id, valorNum, forma, ''),
      { aoPerderResposta: invalidarFiado },
    )
    if (!resultado) return
    setRecebendo(false)
    setValor('')
    invalidarFiado()
    invalidarVendas()
  }

  // Erro antes de carregando, como em EstadoDados: o SWR mantém `isLoading`
  // ligado enquanto tenta de novo, e o spinner esconderia a falha.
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

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo justify-center">
          <Carregando />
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
                inputMode="decimal"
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
          {envio.erro && <AvisoErro mensagem={envio.erro} />}
          <button className="botao" disabled={envio.enviando} onClick={confirmarRecebimento}>
            {envio.enviando ? 'Registrando…' : 'Confirmar pagamento'}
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
