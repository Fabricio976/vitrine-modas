'use client'

import { TAMANHOS_LETRA, tipoUsaTamanhoLivre, tipoNaoTemTamanho } from '@/lib/peca/tamanhos'

/**
 * O campo muda de forma conforme o tipo da peça, e é isso que o mantém num
 * componente só: boné não tem grade (fica "Único", travado), short/sunga/
 * bermuda vêm numerados (texto livre) e todo o resto usa a grade de letras.
 * Duas telas cadastram peça — deixar a regra em duas cópias fazia uma delas
 * pedir tamanho onde a outra não pedia.
 */
export function CampoTamanho({
  tipo,
  valor,
  onChange,
}: {
  tipo: string
  valor: string
  onChange: (valor: string) => void
}) {
  return (
    <div className="campo">
      <label>Tamanho</label>
      {tipoNaoTemTamanho(tipo) ? (
        <input className="entrada" value="Único" disabled />
      ) : !tipo.trim() || tipoUsaTamanhoLivre(tipo) ? (
        <input
          className="entrada"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Tamanho"
        />
      ) : (
        <select className="entrada" value={valor} onChange={(e) => onChange(e.target.value)}>
          <option value="">Escolha…</option>
          {TAMANHOS_LETRA.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      )}
    </div>
  )
}
