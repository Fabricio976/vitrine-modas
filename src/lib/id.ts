/**
 * UUID v4. `crypto.randomUUID()` exige contexto seguro (https ou localhost) —
 * fica indisponível ao acessar a loja pelo IP da rede local em http, o que
 * derrubava a venda com "crypto.randomUUID is not a function". `getRandomValues`
 * não tem essa restrição, então monta o UUID manualmente a partir dele quando
 * `randomUUID` não existir.
 */
export function gerarId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
