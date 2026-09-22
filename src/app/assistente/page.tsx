'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Topo } from '@/components/Topo'
import { AvisoErro } from '@/components/AvisoErro'
import { invalidarEstoque } from '@/lib/cache/invalidar'
import { aplicarProposta, desfazerOperacao } from '@/actions/assistente'
import { conversar } from '@/lib/assistente/cliente'
import type { Mensagem, Proposta } from '@/lib/assistente/tipos'
import { CartaoProposta } from './CartaoProposta'

type Bloco =
  | { tipo: 'mensagem'; mensagem: Mensagem }
  | { tipo: 'proposta'; proposta: Proposta; pedido: string; aplicada: { operacaoId?: string } | null }

export default function PaginaAssistente() {
  const router = useRouter()
  const [blocos, setBlocos] = useState<Bloco[]>([])
  const [texto, setTexto] = useState('')
  const [pensando, setPensando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  /**
   * A conversa cresce para baixo e a página não acompanha sozinha: a resposta
   * nasce fora da área visível e a pessoa tem que ir atrás dela.
   *
   * Depende da CONTAGEM de blocos, não do conteúdo: aplicar ou desfazer uma
   * proposta troca o bloco no lugar, e rolar ali tiraria da vista justamente o
   * cartão que ela acabou de tocar.
   *
   * Rola o documento até o fim em vez de `scrollIntoView` numa âncora: o
   * `scrollIntoView` encosta o alvo na borda de baixo da JANELA, e a barra de
   * escrever é `fixed` por cima dela — a última mensagem parava 52px atrás da
   * barra. O fim do documento já inclui o `padding-bottom` de `.corpo.comdoca`,
   * que é a folga calculada para essa barra.
   *
   * Sem `behavior: 'smooth'` de propósito: rolagem animada não roda com a
   * página em segundo plano, e é comum a pessoa atender um cliente enquanto o
   * modelo pensa. Ela voltaria para a tela parada onde estava, que é o
   * problema que este efeito existe para resolver.
   */
  useEffect(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
  }, [blocos.length, pensando])

  /** O que o modelo já viu. Propostas não entram: para ele, elas viraram
   * `functionResponse` dentro da própria volta de conversa. */
  function historico(): Mensagem[] {
    return blocos.filter((b) => b.tipo === 'mensagem').map((b) => b.mensagem)
  }

  async function enviar(pergunta: string) {
    const limpo = pergunta.trim()
    if (!limpo || pensando) return

    setErro(null)
    setTexto('')
    const anterior = historico()
    setBlocos((b) => [...b, { tipo: 'mensagem', mensagem: { papel: 'usuario', texto: limpo } }])
    setPensando(true)

    try {
      const r = await conversar(anterior, limpo)

      if (r.erro) { setErro(r.erro); return }

      setBlocos((b) => [
        ...b,
        { tipo: 'mensagem' as const, mensagem: { papel: 'assistente' as const, texto: r.resposta ?? '' } },
        ...(r.propostas ?? []).map((proposta) => ({
          tipo: 'proposta' as const, proposta, pedido: limpo, aplicada: null,
        })),
      ])
    } catch {
      // Queda de rede ou função fora do ar derrubam a própria chamada, antes de
      // virar `{ erro }`. Sem este catch a tela ficaria em "Pensando…" para
      // sempre, sem dizer nada — a pior forma de falhar.
      //
      // Esta frase escondeu um problema por dias: enquanto a conversa era uma
      // server action, a função do Netlify morria aos 10s e TODA conversa caía
      // aqui, dizendo "verifique a conexão" para quem estava com a conexão boa.
      // Agora a conversa roda numa Edge Function do Supabase (150s), e cair
      // aqui voltou a significar o que a frase diz.
      setErro('Não deu para falar com o servidor. Verifique a conexão e tente de novo.')
    } finally {
      setPensando(false)
    }
  }

  async function aplicar(indice: number, ids: string[]): Promise<string | null> {
    const bloco = blocos[indice]
    if (bloco?.tipo !== 'proposta') return 'Proposta não encontrada.'

    const r = await aplicarProposta(bloco.proposta, ids, bloco.pedido)
    if (r.erro) return r.erro

    invalidarEstoque()
    setBlocos((b) => b.map((x, i) => (
      i === indice && x.tipo === 'proposta'
        ? { ...x, aplicada: { operacaoId: r.operacaoId } }
        : x
    )))
    return null
  }

  async function desfazer(indice: number): Promise<string | null> {
    const bloco = blocos[indice]
    if (bloco?.tipo !== 'proposta' || !bloco.aplicada?.operacaoId) {
      return 'Não há o que desfazer aqui.'
    }

    const r = await desfazerOperacao(bloco.aplicada.operacaoId)
    if (r.erro) return r.erro

    invalidarEstoque()
    setBlocos((b) => b.map((x, i) => (
      i === indice && x.tipo === 'proposta' ? { ...x, aplicada: null } : x
    )))
    return null
  }

  return (
    <div className="tela-app tela-assistente">
      <Topo titulo="Assistente" aoVoltar={() => router.push('/')} />

      <div className="corpo comdoca">
        {blocos.map((bloco, i) => (
          bloco.tipo === 'mensagem' ? (
            <div
              key={i}
              className={bloco.mensagem.papel === 'usuario' ? 'cartao fala meu' : 'cartao fala'}
            >
              {bloco.mensagem.texto}
            </div>
          ) : (
            <CartaoProposta
              key={i}
              proposta={bloco.proposta}
              aplicada={bloco.aplicada}
              onAplicar={(ids) => aplicar(i, ids)}
              onDesfazer={() => desfazer(i)}
            />
          )
        ))}

        {pensando && (
          <div className="pensando">
            <span className="spinner" aria-hidden="true" />
            Pensando…
          </div>
        )}

        {erro && <AvisoErro mensagem={erro} />}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); enviar(texto) }}
        className="doca-entrada"
      >
        <input
          className="entrada"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Como posso ajudar?"
          disabled={pensando}
          autoFocus
        />
        <button type="submit" className="botao" disabled={pensando || !texto.trim()}>
          Enviar
        </button>
      </form>
    </div>
  )
}
