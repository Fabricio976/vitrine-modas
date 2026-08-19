/** DDD que a maioria dos clientes da loja tem — poupa o toque de quem é local, mas continua editável. */
export const DDD_PADRAO = '83'

/**
 * Formata dígitos de telefone brasileiro como "(83) 99999-9999" (celular,
 * 11 dígitos) ou "(83) 9999-9999" (fixo, 10 dígitos), progressivamente
 * enquanto a pessoa digita. Ignora qualquer caractere que não seja dígito,
 * então funciona tanto para o valor bruto quanto para o que já vem mascarado.
 */
export function formatarTelefone(valor: string): string {
  const digitos = valor.replace(/\D/g, '').slice(0, 11)
  if (digitos.length === 0) return ''
  if (digitos.length < 2) return `(${digitos}`

  const ddd = digitos.slice(0, 2)
  const resto = digitos.slice(2)
  if (resto.length === 0) return `(${ddd}) `

  const divisorCelular = digitos.length > 10
  const meio = resto.slice(0, divisorCelular ? 5 : 4)
  const fim = resto.slice(divisorCelular ? 5 : 4)
  return fim ? `(${ddd}) ${meio}-${fim}` : `(${ddd}) ${meio}`
}
