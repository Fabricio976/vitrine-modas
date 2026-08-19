import { describe, it, expect } from 'vitest'
import { formatarTelefone, DDD_PADRAO } from '@/lib/telefone'

describe('formatarTelefone', () => {
  it('devolve vazio para entrada vazia', () => {
    expect(formatarTelefone('')).toBe('')
  })

  it('abre o parênteses assim que o primeiro dígito do DDD chega', () => {
    expect(formatarTelefone('8')).toBe('(8')
  })

  it('fecha o DDD com espaço assim que os dois dígitos chegam', () => {
    expect(formatarTelefone('83')).toBe('(83) ')
  })

  it('não quebra em bloco de 4 enquanto o número ainda pode ser fixo ou celular', () => {
    expect(formatarTelefone('839')).toBe('(83) 9')
    expect(formatarTelefone('83912')).toBe('(83) 912')
  })

  it('formata fixo como 4+4 quando o total fecha em 10 dígitos', () => {
    expect(formatarTelefone('8332145678')).toBe('(83) 3214-5678')
  })

  it('formata celular como 5+4 quando o total chega a 11 dígitos', () => {
    expect(formatarTelefone('83991234567')).toBe('(83) 99123-4567')
  })

  it('a mesma sequência de dígitos vira celular assim que o 11º dígito é digitado', () => {
    // "(83) 9123-4567" (fixo, 10) -> acrescenta um dígito -> vira celular (11)
    expect(formatarTelefone('83912345678')).toBe('(83) 91234-5678')
  })

  it('ignora dígitos além do 11º', () => {
    expect(formatarTelefone('839912345678999')).toBe('(83) 99123-4567')
  })

  it('extrai só os dígitos, mesmo que a entrada já venha mascarada', () => {
    expect(formatarTelefone('(83) 99123-4567')).toBe('(83) 99123-4567')
  })

  it('DDD padrão da loja é 83', () => {
    expect(DDD_PADRAO).toBe('83')
    expect(formatarTelefone(DDD_PADRAO)).toBe('(83) ')
  })
})
