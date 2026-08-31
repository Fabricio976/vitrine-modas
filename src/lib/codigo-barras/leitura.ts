/**
 * Uma etiqueta parada na frente da camera decodifica em todo quadro. Sem
 * filtro, um unico gesto viraria dezenas de leituras. Para evitar isso, criou um filtro de anti-repetição.
 */
export function criarAntiRepeticao(janelaMs = 1500) {
  const ultima = new Map<string, number>()

  return function passa(codigo: string, agoraMs: number): boolean {
    const anterior = ultima.get(codigo)
    if (anterior !== undefined && agoraMs - anterior < janelaMs) return false
    ultima.set(codigo, agoraMs)
    return true
  }
}
