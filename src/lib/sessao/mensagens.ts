/** Aviso do login quando há venda na fila offline. Null quando não há nada a dizer. */
export function mensagemFilaPendente(quantidade: number): string | null {
  if (quantidade <= 0) return null
  return quantidade === 1
    ? '1 venda esperando para subir — entre novamente para enviá-la'
    : `${quantidade} vendas esperando para subir — entre novamente para enviá-las`
}
