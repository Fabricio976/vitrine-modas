'use client'

import { useEffect, useRef } from 'react'

/**
 * Faz o botão/gesto de voltar do celular repetir a mesma ação da setinha de
 * voltar em tela, em vez de sair do fluxo inteiro — a tela usa passos
 * internos (estado do React), não rotas, então por padrão o navegador não
 * sabe voltar um passo e sai da página.
 *
 * `aoVoltar` deve aplicar o passo anterior e devolver `true` quando tratou o
 * voltar, ou devolver `false` no passo raiz do fluxo — aí deixa o navegador
 * voltar de verdade (sair da tela).
 */
export function useVoltarFisico(aoVoltar: () => boolean) {
  const aoVoltarRef = useRef(aoVoltar)

  useEffect(() => {
    aoVoltarRef.current = aoVoltar
  })

  useEffect(() => {
    window.history.pushState({ voltarFisico: true }, '')

    function aoPopstate() {
      if (aoVoltarRef.current()) window.history.pushState({ voltarFisico: true }, '')
    }

    window.addEventListener('popstate', aoPopstate)
    return () => window.removeEventListener('popstate', aoPopstate)
  }, [])
}
