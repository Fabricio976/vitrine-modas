import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mutate } from 'swr'
import { chaves } from '@/lib/cache/chaves'
import { invalidarCatalogo, invalidarEstoque, invalidarVendas, invalidarFiado } from '@/lib/cache/invalidar'

vi.mock('swr', () => ({ mutate: vi.fn() }))

/** Extrai o predicado passado pro `mutate` mockado e aplica numa chave. */
function aceita(chamadaIndex: number, chave: string): boolean {
  const predicado = vi.mocked(mutate).mock.calls[chamadaIndex][0] as (key: unknown) => boolean
  return predicado(chave)
}

describe('invalidar', () => {
  beforeEach(() => {
    vi.mocked(mutate).mockClear()
  })

  it('invalidarCatalogo atinge só chaves de catálogo', () => {
    invalidarCatalogo()
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(aceita(0, chaves.catalogoMarcas())).toBe(true)
    expect(aceita(0, chaves.catalogoTipos())).toBe(true)
    expect(aceita(0, chaves.estoqueLista())).toBe(false)
    expect(aceita(0, chaves.fiadoDevedores())).toBe(false)
  })

  it('invalidarEstoque atinge estoque, repor, vendidos e painel — mas não dia nem fiado', () => {
    invalidarEstoque()
    expect(aceita(0, chaves.estoqueLista())).toBe(true)
    expect(aceita(0, chaves.estoquePendentes())).toBe(true)
    expect(aceita(0, chaves.reporBaixo())).toBe(true)
    expect(aceita(0, chaves.reporParado())).toBe(true)
    expect(aceita(0, chaves.vendidosTop())).toBe(true)
    expect(aceita(0, chaves.painelDiario())).toBe(true)
    expect(aceita(0, chaves.painelResumo('2026-08-01'))).toBe(true)
    expect(aceita(0, chaves.diaVendasHoje())).toBe(false)
    expect(aceita(0, chaves.fiadoDevedores())).toBe(false)
    expect(aceita(0, chaves.catalogoMarcas())).toBe(false)
  })

  it('invalidarVendas atinge dia, painel, repor, vendidos e também estoque', () => {
    invalidarVendas()
    expect(aceita(0, chaves.diaVendasHoje())).toBe(true)
    expect(aceita(0, chaves.diaVendasDoMes('2026-08-01'))).toBe(true)
    expect(aceita(0, chaves.painelResumo('2026-08-01'))).toBe(true)
    expect(aceita(0, chaves.reporBaixo())).toBe(true)
    expect(aceita(0, chaves.vendidosTop())).toBe(true)
    expect(aceita(0, chaves.estoqueLista())).toBe(true)
    expect(aceita(0, chaves.fiadoDevedores())).toBe(false)
    expect(aceita(0, chaves.catalogoMarcas())).toBe(false)
  })

  it('invalidarFiado atinge só chaves de fiado', () => {
    invalidarFiado()
    expect(aceita(0, chaves.fiadoDevedores())).toBe(true)
    expect(aceita(0, chaves.fiadoExtrato('cliente-1'))).toBe(true)
    expect(aceita(0, chaves.estoqueLista())).toBe(false)
    expect(aceita(0, chaves.diaVendasHoje())).toBe(false)
  })

  it('o predicado ignora chaves que não são string (SWR aceita array/objeto como chave)', () => {
    invalidarEstoque()
    expect(aceita(0, ['estoque:lista', 1] as unknown as string)).toBe(false)
  })
})
