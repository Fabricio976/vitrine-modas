import { describe, it, expect } from 'vitest'
import { inicioDoDiaNaLoja, inicioDoMesNaLoja, horaNaLoja } from '@/lib/data'

describe('inicioDoDiaNaLoja', () => {
  it('usa o dia da loja, não o dia UTC', () => {
    // 18/08 01:30 UTC ainda é 17/08 22:30 em São Paulo: uma venda feita agora
    // pertence ao fechamento do dia 17.
    const noite = new Date('2026-08-18T01:30:00Z')
    expect(inicioDoDiaNaLoja(noite)).toBe('2026-08-17T00:00:00-03:00')
  })

  it('acerta o dia no meio da tarde', () => {
    const tarde = new Date('2026-08-17T18:00:00Z')
    expect(inicioDoDiaNaLoja(tarde)).toBe('2026-08-17T00:00:00-03:00')
  })

  it('vira o dia às 3h UTC, que é meia-noite na loja', () => {
    const logoAntes = new Date('2026-08-18T02:59:00Z')
    const logoDepois = new Date('2026-08-18T03:01:00Z')

    expect(inicioDoDiaNaLoja(logoAntes)).toBe('2026-08-17T00:00:00-03:00')
    expect(inicioDoDiaNaLoja(logoDepois)).toBe('2026-08-18T00:00:00-03:00')
  })

  it('devolve um instante que o Date entende', () => {
    const noite = new Date('2026-08-18T01:30:00Z')
    const inicio = new Date(inicioDoDiaNaLoja(noite))

    expect(Number.isNaN(inicio.getTime())).toBe(false)
    // A venda das 22h30 tem que cair depois do início do dia da loja.
    expect(noite.getTime()).toBeGreaterThan(inicio.getTime())
  })
})

describe('inicioDoMesNaLoja', () => {
  it('não vira o mês antes da hora', () => {
    // 01/09 01h30 UTC ainda é 31/08 22h30 em São Paulo: uma venda feita agora
    // pertence ao fechamento de agosto.
    expect(inicioDoMesNaLoja(new Date('2026-09-01T01:30:00Z'))).toBe('2026-08-01')
  })

  it('vira o mês na meia-noite da loja', () => {
    expect(inicioDoMesNaLoja(new Date('2026-09-01T03:01:00Z'))).toBe('2026-09-01')
  })

  it('usa o mês corrente no meio do mês', () => {
    expect(inicioDoMesNaLoja(new Date('2026-08-17T18:00:00Z'))).toBe('2026-08-01')
  })
})

describe('horaNaLoja', () => {
  it('formata no fuso da loja, não no do servidor', () => {
    expect(horaNaLoja('2026-08-18T01:30:00Z')).toBe('22:30')
  })
})
