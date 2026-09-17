export function mensagemFilaPendente(quantidade: number): string | null {
  if (quantidade <= 0) return null
  return quantidade === 1
    ? '1 venda esperando para subir — entre novamente para enviá-la'
    : `${quantidade} vendas esperando para subir — entre novamente para enviá-las`
}
