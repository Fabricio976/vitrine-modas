'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarFiado } from '@/lib/cache/invalidar'
import { useParams, useRouter } from 'next/navigation'
import { extratoDoCliente, receberPagamento, listarDevedores } from '@/actions/fiado'
import { formatarReal } from '@/lib/formatar'
import { IconeSetaEsquerda } from '@/components/Icones'
import { Carregando } from '@/components/Carregando'
import { AvisoErro } from '@/components/AvisoErro'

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
  const [forma, setForma] = useState<'pix' | 'dinheiro' | 'cartao'>('pix')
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
  }

  if (carregando) {
    return (
      <div className="tela-app">
        <div className="corpo" style={{ justifyContent: 'center' }}>
          <Carregando />
        </div>
      </div>
    )
  }

  if (erroCarregamento) {
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => router.push('/mais/fiado')}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Erro</span>
        </div>
        <div className="corpo">
          <AvisoErro mensagem={erroCarregamento.message} />
        </div>
      </div>
    )
  }

  if (!cliente) {
    return (
      <div className="tela-app">
        <div className="topo">
          <button className="voltar" onClick={() => router.push('/mais/fiado')}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Sem dívida</span>
        </div>
        <div className="corpo" style={{ justifyContent: 'center' }}>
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
        <div className="topo">
          <button className="voltar" onClick={() => setRecebendo(false)}>
            <IconeSetaEsquerda width={20} height={20} />
          </button>
          <span className="titulo">Receber pagamento</span>
        </div>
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
          <div className="opcoes tres">
            {(['pix', 'dinheiro', 'cartao'] as const).map((f) => (
              <button
                key={f}
                className={`opcao centro${forma === f ? ' escolhida' : ''}`}
                onClick={() => setForma(f)}
              >
                {f === 'pix' ? 'Pix' : f === 'dinheiro' ? 'Dinheiro' : 'Cartão'}
              </button>
            ))}
          </div>
          {erro && (
            <div className="aviso erro">
              <span className="icone">!</span>
              <span>{erro}</span>
            </div>
          )}
          <button className="botao" disabled={enviando} onClick={confirmarRecebimento}>
            {enviando ? 'Registrando…' : 'Confirmar pagamento'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais/fiado')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">{cliente.nome}</span>
      </div>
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
