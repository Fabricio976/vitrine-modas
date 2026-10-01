/** Devolve outro conjunto porque o estado do React só re-renderiza com uma instância nova. */
export function alternarNoConjunto<T>(conjunto: ReadonlySet<T>, valor: T): Set<T> {
  const novo = new Set(conjunto)
  if (novo.has(valor)) novo.delete(valor)
  else novo.add(valor)
  return novo
}
