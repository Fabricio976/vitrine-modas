'use client'

import { useState } from 'react'
import { normalizar } from '@/lib/texto'

/**
 * Input de texto livre que abre um dropdown com as opções já cadastradas.
 * Nunca restringe a valores existentes — digitar algo novo continua criando
 * marca/tipo, o dropdown só ajuda a achar e reaproveitar o que já existe.
 */
export function CampoComSugestoes({
  label,
  value,
  onChange,
  opcoes,
  placeholder,
}: {
  label: string
  value: string
  onChange: (valor: string) => void
  opcoes: string[]
  placeholder?: string
}) {
  const [aberto, setAberto] = useState(false)

  const termo = normalizar(value)
  const filtradas = termo ? opcoes.filter((o) => normalizar(o).includes(termo)) : opcoes

  return (
    <div className="campo relative">
      <label>{label}</label>
      <input
        className="entrada"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setAberto(true)}
        onBlur={() => setAberto(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false)
        }}
        placeholder={placeholder}
        autoComplete="off"
      />
      {aberto && filtradas.length > 0 && (
        // onMouseDown com preventDefault: sem isso o clique no botão tira o
        // foco do input (blur) antes do onClick disparar, e a lista some
        // sem selecionar nada.
        <div className="sugestoes" onMouseDown={(e) => e.preventDefault()}>
          {filtradas.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => {
                onChange(o)
                setAberto(false)
              }}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
