export const DDD_PADRAO = '83'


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
