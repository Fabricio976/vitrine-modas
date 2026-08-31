'use client'

import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'
import { criarMiddlewareSessao } from '@/lib/sessao/swr'

// Criado uma vez, fora do componente: um middleware novo a cada render faria
// o SWR remontar os hooks.
const middlewareSessao = criarMiddlewareSessao()

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ revalidateOnFocus: true, dedupingInterval: 3000, use: [middlewareSessao] }}>
      {children}
    </SWRConfig>
  )
}
