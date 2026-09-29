import { useState } from 'react'

/**
 * Texto padrão para escrita. Quando a rede cai na volta, a mudança pode ter
 * entrado mesmo assim — repetir às cegas registraria duas vezes (recebimento de
 * fiado não tem chave de idempotência). Leitura passa o seu próprio texto.
 */
export const FALHA_DE_ESCRITA =
  'Não deu para confirmar com o servidor. Confira se a mudança entrou antes de tentar de novo.'
/**
 * Server action e fetch rejeitam quando a rede cai ou a função morre, antes de
 * virar `{ erro }`. Sem o catch e o finally, a tela ficava em "Salvando…" para
 * sempre, sem dizer nada — cada envio tinha a sua cópia do par erro + flag, e só
 * um deles tratava a rejeição.
 *
 * `aoPerderResposta` recarrega o que a tela mostra quando a resposta se perde:
 * sem isso, a conferência que a mensagem pede olharia o dado de antes do envio
 * e diria "não entrou" — e a pessoa repetiria a escrita.
 */
export async function executarEnvio<T>(
  acao: () => Promise<T>,
  estado: { setErro: (erro: string | null) => void; setEnviando: (enviando: boolean) => void },
  mensagemDeFalha: string,
  opcoes: { aoPerderResposta?: () => void } = {},
): Promise<T | null> {
  estado.setErro(null)
  estado.setEnviando(true)
  try {
    const resultado = await acao()
    const erro = (resultado as { erro?: unknown } | undefined)?.erro
    if (typeof erro === 'string' && erro) {
      estado.setErro(erro)
      return null
    }
    return resultado
  } catch (e) {
    console.error('envio:', e)
    estado.setErro(mensagemDeFalha)
    opcoes.aoPerderResposta?.()
    return null
  } finally {
    estado.setEnviando(false)
  }
}

export function useEnvio(mensagemDeFalha = FALHA_DE_ESCRITA) {
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const enviar = <T,>(acao: () => Promise<T>, opcoes?: { aoPerderResposta?: () => void }) =>
    executarEnvio(acao, { setErro, setEnviando }, mensagemDeFalha, opcoes)
  return { erro, setErro, enviando, enviar }
}
