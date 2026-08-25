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

  it('marca a dedução por e-mail como confiável', () => {
    // O domínio é escolha do próprio emitente: é o sinal mais forte que a nota dá.
    expect(cab.marcaConfiavel).toBe(true)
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

  it('sem e-mail, cai na razão social e avisa que o palpite é fraco', () => {
    // Esta nota não traz e-mail. O nome comercial real é "Greenish", que não
    // aparece em lugar nenhum do PDF — daí o palpite entrar como não confiável.
    expect(cab.marcaSugerida).toBe('Ondas')
    expect(cab.marcaConfiavel).toBe(false)
  })
})

describe('marca deduzida da razão social', () => {
  const comEmitente = (razao: string) =>
    parsearCabecalho(`RECEBEMOS DE ${razao} OS PRODUTOS`)

  it('corta o ramo de atividade e o tipo societário', () => {
    expect(comEmitente('ONDAS IND.E COM.DE CONFECCOES LTDA.').marcaSugerida).toBe('Ondas')
    expect(comEmitente('SAND BEACH INDUSTRIA DE CONFECCOES LTDA').marcaSugerida).toBe('Sand Beach')
    expect(comEmitente('DUDALINA S.A.').marcaSugerida).toBe('Dudalina')
    expect(comEmitente('MALWEE MALHAS LTDA').marcaSugerida).toBe('Malwee')
  })

  it('nunca devolve palpite quando o nome próprio não sobra', () => {
    // Sem nome próprio antes do ramo, qualquer chute seria invenção.
    expect(comEmitente('CONFECCOES REUNIDAS LTDA').marcaSugerida).toBeNull()
    expect(comEmitente('INDUSTRIA E COMERCIO DE ROUPAS LTDA').marcaSugerida).toBeNull()
  })

  it('prefere o e-mail à razão social quando os dois existem', () => {
    const cab = parsearCabecalho(
      'RECEBEMOS DE SAND BEACH INDUSTRIA DE CONFECCOES LTDA OS PRODUTOS\nE-MAIL: x@maresia.com.br',
    )
    expect(cab.marcaSugerida).toBe('Maresia')
    expect(cab.marcaConfiavel).toBe(true)
  })

  it('sem emitente e sem e-mail, não inventa nada', () => {
    const cab = parsearCabecalho('nada aqui')
    expect(cab.marcaSugerida).toBeNull()
    expect(cab.marcaConfiavel).toBe(false)
  })
})

