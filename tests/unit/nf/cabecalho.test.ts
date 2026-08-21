import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearCabecalho } from '@/lib/nf/cabecalho'

const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')

describe('parsearCabecalho', () => {
  const cab = parsearCabecalho(texto)

  it('monta a chave de acesso com 44 dígitos', () => {
    expect(cab.chaveAcesso).toBe('23260701755087000170550010003920281007913218')
    expect(cab.chaveAcesso).toHaveLength(44)
  })

  it('lê o CNPJ do emitente', () => {
    expect(cab.cnpj).toBe('01755087000170')
  })

  it('lê a razão social pela frase padrão do DANFE', () => {
    expect(cab.emitente).toBe('SAND BEACH INDUSTRIA DE CONFECCOES LTDA')
  })

  it('deduz a marca pelo domínio do e-mail', () => {
    // A marca não aparece em nenhuma linha de item — só aqui.
    expect(cab.marcaSugerida).toBe('Maresia')
  })

  it('lê o valor total mesmo quebrado em duas linhas', () => {
    // No PDF real "VALOR NOTA" e "R$ 4.070,05" caem em linhas separadas.
    expect(cab.valorTotal).toBe(4070.05)
  })

  it('devolve nulos sem quebrar em texto irreconhecível', () => {
    const vazio = parsearCabecalho('nada aqui')
    expect(vazio.chaveAcesso).toBeNull()
    expect(vazio.marcaSugerida).toBeNull()
  })

  it('ignora domínios genéricos de e-mail', () => {
    const t = 'E-MAIL: vendas@gmail.com'
    expect(parsearCabecalho(t).marcaSugerida).toBeNull()
  })
})

describe('parsearCabecalho (layout Linx - Ondas)', () => {
  const textoOndas = readFileSync('tests/fixtures/danfe-ondas.txt', 'utf-8')
  const cab = parsearCabecalho(textoOndas)

  it('lê a chave de acesso com 44 dígitos', () => {
    expect(cab.chaveAcesso).toBe('23260802851704000101550010001639251303693599')
    expect(cab.chaveAcesso).toHaveLength(44)
  })

  it('lê o CNPJ do emitente', () => {
    expect(cab.cnpj).toBe('02851704000101')
  })

  it('lê a razão social do emitente', () => {
    expect(cab.emitente).toBe('ONDAS IND.E COM.DE CONFECCOES LTDA.')
  })

  it('lê o valor total da nota', () => {
    expect(cab.valorTotal).toBe(3288.60)
  })
})

