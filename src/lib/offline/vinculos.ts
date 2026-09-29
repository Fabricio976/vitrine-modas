import { classificarErro } from './fila'

export type VinculoNaFila = {
  id: string
  codigo: string
  itemId: string
  criadoEm: string
}

export type ResultadoVinculo =
  | { status: 'criado' }
  | { status: 'ja_existia' }
  | { status: 'conflito'; item_id_atual: string; origem_atual?: string }

export type RespostaDoVinculo =
  | { data: ResultadoVinculo; error: null }
  | { data: null; error: { code?: string; message: string } }

export type DesfechoVinculo =
  | { acao: 'manter' }
  | { acao: 'manter'; recusa: string }
  | { acao: 'remover' }
  | { acao: 'remover'; aviso: 'divergente'; itemIdOficial: string }

export function desfechoDoVinculo(resposta: RespostaDoVinculo, itemIdLocal: string): DesfechoVinculo {
  // Sem rede é esperado: fica na fila e a próxima volta tenta de novo. Recusa do
  // banco também fica — nada se perde —, mas leva o motivo: ela não passa na
  // próxima volta, e sem aviso seria reenviada para sempre sem ninguém saber.
  if (resposta.error) {
    return classificarErro(resposta.error.code, resposta.error.message) === 'repetir'
      ? { acao: 'manter' }
      : { acao: 'manter', recusa: resposta.error.message }
  }

  const resultado = resposta.data
  if (resultado.status === 'conflito') {
    return resultado.item_id_atual === itemIdLocal
      ? { acao: 'remover' }
      : { acao: 'remover', aviso: 'divergente', itemIdOficial: resultado.item_id_atual }
  }

  return { acao: 'remover' }
}
