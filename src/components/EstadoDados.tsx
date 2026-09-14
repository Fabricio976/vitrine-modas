import type { ReactNode } from 'react'
import { Carregando } from './Carregando'
import { AvisoErro } from './AvisoErro'

/**
 * A escada erro → carregando → conteúdo que toda tela com SWR escrevia à mão.
 *
 * O erro vem antes do carregando de propósito: o SWR mantém `isLoading` ligado
 * enquanto tenta de novo, e mostrar o spinner por cima de uma falha real
 * esconderia a falha atrás de uma tela que parece só lenta.
 */
export function EstadoDados({
  erro,
  carregando,
  children,
}: {
  erro: { message: string } | undefined
  carregando: boolean
  children: ReactNode
}) {
  if (erro) return <AvisoErro mensagem={erro.message} />
  if (carregando) return <Carregando />
  return <>{children}</>
}
