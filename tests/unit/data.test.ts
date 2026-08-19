import { describe, it, expect, vi, afterEach } from 'vitest'
import { inicioDoDiaNaLoja, inicioDoMesNaLoja, limitesDoMesNaLoja, horaNaLoja } from '@/lib/data'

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

describe('limitesDoMesNaLoja', () => {
  afterEach(() => vi.useRealTimers())

  it('calcula os limites a partir do mês pedido, não do relógio no momento da chamada', () => {
    // O Brasil não tem horário de verão hoje, então -03:00 vale para
    // qualquer mês testável agora — este teste não prova a diferença de
    // deslocamento entre "agora" e o mês consultado (só um outro fuso com
    // DST provaria isso). O que ele garante é que o resultado não muda
    // conforme o relógio do sistema, que é a regressão que causava o bug:
    // usar `new Date()` para calcular o deslocamento em vez de uma data
    // dentro do próprio mês consultado.
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    expect(limitesDoMesNaLoja('2026-08-01')).toEqual({
      inicio: '2026-08-01T00:00:00-03:00',
      fim: '2026-09-01T00:00:00-03:00',
    })
  })

  it('vira o ano ao consultar dezembro', () => {
    expect(limitesDoMesNaLoja('2026-12-01')).toEqual({
      inicio: '2026-12-01T00:00:00-03:00',
      fim: '2027-01-01T00:00:00-03:00',
    })
  })

  it('sem argumento usa o mês corrente no fuso da loja', () => {
    vi.setSystemTime(new Date('2026-08-17T18:00:00Z'))
    expect(limitesDoMesNaLoja()).toEqual({
      inicio: '2026-08-01T00:00:00-03:00',
      fim: '2026-09-01T00:00:00-03:00',
    })
  })
})

describe('horaNaLoja', () => {
  it('formata no fuso da loja, não no do servidor', () => {
    expect(horaNaLoja('2026-08-18T01:30:00Z')).toBe('22:30')
  })
})
