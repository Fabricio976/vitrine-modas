'use client'

import { useState } from 'react'
import { Aviso } from '@/components/Aviso'
import { AvisoErro } from '@/components/AvisoErro'
import { plural } from '@/lib/plural'
import { idsDaProposta, idsSelecionados } from '@/lib/assistente/selecao'
import type { Proposta } from '@/lib/assistente/tipos'

/**
 * A confirmação de uma proposta.
 *
 * Tudo aqui é renderizado a partir de `proposta.itens` — os ids e valores que
 * vão de fato para o banco. Em nenhum lugar se exibe o texto que o assistente
 * escreveu: senão ele poderia dizer "ajustei 3 preços" tendo pedido exclusão
 * de 40, e a confirmação viraria teatro.
 */
export function CartaoProposta({
  proposta,
  aplicada,
  onAplicar,
  onDesfazer,
}: {
  proposta: Proposta
  aplicada: { operacaoId?: string } | null
  onAplicar: (ids: string[]) => Promise<string | null>
  onDesfazer: () => Promise<string | null>
}) {
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set())
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const todos = idsDaProposta(proposta)
  const selecionados = idsSelecionados(proposta, desmarcados)
  // Entrada de peça nova ainda não tem id — nada a selecionar, é tudo ou nada.
  const selecionavel = todos.some((id) => id !== '')

  function alternar(itemId: string) {
    setDesmarcados((atual) => {
      const proximo = new Set(atual)
      if (proximo.has(itemId)) proximo.delete(itemId)
      else proximo.add(itemId)
      return proximo
    })
  }

  async function executar(acao: () => Promise<string | null>) {
    setErro(null)
    setOcupado(true)
    try {
      const falha = await acao()
      if (falha) setErro(falha)
    } catch {
      setErro('Não deu para falar com o servidor. Confira no Estoque se a mudança entrou.')
    } finally {
      setOcupado(false)
    }
  }

  if (proposta.itens.length === 0) {
    return (
      <div className="cartao">
        <Aviso tom="atencao">Nenhuma peça se encaixa nessa mudança.</Aviso>
      </div>
    )
  }

  return (
    <div className="cartao lista proposta">
      <div className="linha cabecalho">{proposta.resumo}</div>

      {!proposta.reversivel && (
        <Aviso tom="atencao">
          <strong>Sem desfazer</strong>
          Depois de aplicar, essa mudança não volta.
        </Aviso>
      )}

      {proposta.itens.map((item, i) => {
        const desmarcado = desmarcados.has(item.itemId)
        return (
          <div className="linha" key={`${item.itemId}-${item.campo}-${i}`}>
            {selecionavel && (
              <input
                type="checkbox"
                className="marcador"
                checked={!desmarcado}
                disabled={Boolean(aplicada) || ocupado}
                onChange={() => alternar(item.itemId)}
                aria-label={`Incluir ${item.descricao}`}
              />
            )}
            <div className={desmarcado ? 'info apagado' : 'info'}>
              <div className="nome">{item.descricao}</div>
              <div className="dica">
                {item.campo}: {item.de} → <strong>{item.para}</strong>
              </div>
              {item.fundeCom && (
                <div className="dica">
                  Vai juntar com {item.fundeCom} — os saldos somam e não tem desfazer.
                </div>
              )}
            </div>
          </div>
        )
      })}

      {proposta.fonteWeb && proposta.fonteWeb.length > 0 && (
        <div className="linha">
          <div className="dica">
            Da web:{' '}
            {proposta.fonteWeb.map((f, i) => (
              <span key={f.url}>
                {i > 0 && ', '}
                <a href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a>
              </span>
            ))}
          </div>
        </div>
      )}

      {erro && <AvisoErro mensagem={erro} />}

      {aplicada ? (
        <>
          <Aviso tom="ok">Aplicado.</Aviso>
          {proposta.reversivel && aplicada.operacaoId && (
            <button
              type="button"
              className="botao"
              disabled={ocupado}
              onClick={() => executar(onDesfazer)}
            >
              {ocupado ? 'Desfazendo…' : 'Desfazer'}
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          className="botao"
          disabled={selecionados.length === 0 || ocupado}
          onClick={() => executar(() => onAplicar(selecionados))}
        >
          {ocupado
            ? 'Aplicando…'
            : `Aplicar em ${plural(selecionados.length, 'peça', 'peças')}`}
        </button>
      )}
    </div>
  )
}
