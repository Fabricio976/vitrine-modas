import { describe, it, expect } from 'vitest'
import { chaves } from '@/lib/cache/chaves'

describe('chaves', () => {
  it('gera chaves estáveis para dados sem parâmetro', () => {
    expect(chaves.catalogoMarcas()).toBe('catalogo:marcas')
    expect(chaves.catalogoTipos()).toBe('catalogo:tipos')
    expect(chaves.estoqueLista()).toBe('estoque:lista')
    expect(chaves.estoquePendentes()).toBe('estoque:pendentes')
    expect(chaves.diaVendasHoje()).toBe('dia:vendas:hoje')
    expect(chaves.painelDiario()).toBe('painel:diario')
    expect(chaves.reporParado()).toBe('repor:parado')
    expect(chaves.vendidosTop()).toBe('vendidos:top')
    expect(chaves.fiadoDevedores()).toBe('fiado:devedores')
  })

  it('gera chamando duas vezes a mesma chave para o mesmo parâmetro', () => {
    expect(chaves.diaVendasDoMes('2026-08-01')).toBe(chaves.diaVendasDoMes('2026-08-01'))
    expect(chaves.painelResumo('2026-08-01')).toBe(chaves.painelResumo('2026-08-01'))
    expect(chaves.painelPorMarca('2026-08-01')).toBe(chaves.painelPorMarca('2026-08-01'))
    expect(chaves.painelEvolucao(['2026-06-01', '2026-07-01'])).toBe(chaves.painelEvolucao(['2026-06-01', '2026-07-01']))
    expect(chaves.painelPecasDaMarca('2026-08-01', 'marca-1')).toBe(chaves.painelPecasDaMarca('2026-08-01', 'marca-1'))
    expect(chaves.fiadoExtrato('abc-123')).toBe(chaves.fiadoExtrato('abc-123'))
  })

  it('gera chaves diferentes para parâmetros diferentes', () => {
    expect(chaves.diaVendasDoMes('2026-08-01')).not.toBe(chaves.diaVendasDoMes('2026-07-01'))
    expect(chaves.painelResumo('2026-08-01')).not.toBe(chaves.painelResumo('2026-07-01'))
    expect(chaves.painelPorMarca('2026-08-01')).not.toBe(chaves.painelPorMarca('2026-07-01'))
    expect(chaves.painelEvolucao(['2026-06-01', '2026-07-01'])).not.toBe(chaves.painelEvolucao(['2026-05-01', '2026-06-01']))
    expect(chaves.painelPecasDaMarca('2026-08-01', 'marca-1')).not.toBe(chaves.painelPecasDaMarca('2026-07-01', 'marca-1'))
    expect(chaves.painelPecasDaMarca('2026-08-01', 'marca-1')).not.toBe(chaves.painelPecasDaMarca('2026-08-01', 'marca-2'))
    expect(chaves.fiadoExtrato('abc-123')).not.toBe(chaves.fiadoExtrato('def-456'))
  })

  it('cada chave carrega o prefixo do seu domínio, para o mutate por prefixo funcionar', () => {
    expect(chaves.catalogoMarcas()).toMatch(/^catalogo:/)
    expect(chaves.catalogoTipos()).toMatch(/^catalogo:/)
    expect(chaves.estoqueLista()).toMatch(/^estoque:/)
    expect(chaves.estoquePendentes()).toMatch(/^estoque:/)
    expect(chaves.diaVendasHoje()).toMatch(/^dia:/)
    expect(chaves.diaVendasDoMes('2026-08-01')).toMatch(/^dia:/)
    expect(chaves.painelResumo('2026-08-01')).toMatch(/^painel:/)
    expect(chaves.painelDiario()).toMatch(/^painel:/)
    expect(chaves.painelPorMarca('2026-08-01')).toMatch(/^painel:/)
    expect(chaves.painelEvolucao(['2026-08-01'])).toMatch(/^painel:/)
    expect(chaves.painelPecasDaMarca('2026-08-01', 'marca-1')).toMatch(/^painel:/)
    expect(chaves.reporParado()).toMatch(/^repor:/)
    expect(chaves.vendidosTop()).toMatch(/^vendidos:/)
    expect(chaves.fiadoDevedores()).toMatch(/^fiado:/)
    expect(chaves.fiadoExtrato('abc-123')).toMatch(/^fiado:/)
  })
})
