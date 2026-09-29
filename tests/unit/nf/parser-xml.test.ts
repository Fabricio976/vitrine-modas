import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parsearNotaXml } from '@/lib/nf/parser-xml'

const xml = readFileSync('tests/fixtures/nfe-ondas.xml', 'utf-8')

describe('parsearNotaXml', () => {
  const { cabecalho, itens } = parsearNotaXml(xml)

  it('lê todos os itens da nota', () => {
    expect(itens).toHaveLength(40)
  })

  it('lê o código de barras de cada item', () => {
    expect(itens.every((i) => i.codigoBarras !== null)).toBe(true)
    const unicos = new Set(itens.map((i) => i.codigoBarras))
    expect(unicos.size).toBe(40)
  })

  it('casa código de barras com o tamanho certo', () => {
    const t42 = itens.find((i) => i.codigoProduto === 'BER10011796200042')
    const t46 = itens.find((i) => i.codigoProduto === 'BER10011796200046')
    expect(t42?.codigoBarras).toBe('7893613989328')
    expect(t46?.codigoBarras).toBe('7893613989342')
  })

  it('lê descrição, quantidade e valores', () => {
    const t42 = itens.find((i) => i.codigoProduto === 'BER10011796200042')
    expect(t42?.descricao).toBe('BOARDSHORT ULTRALIGHT BASIC PRETO 42')
    expect(t42?.quantidade).toBe(1)
    expect(t42?.valorUnitario).toBe(87.15)
    expect(t42?.valorTotal).toBe(87.15)
    expect(t42?.ncm).toBe('62034900')
  })

  it('lê o cabeçalho de campos estruturados', () => {
    expect(cabecalho.chaveAcesso).toBe('23260802851704000101550010001639251303693599')
    expect(cabecalho.cnpj).toBe('02851704000101')
    expect(cabecalho.emitente).toBe('ONDAS IND.E COM.DE CONFECCOES LTDA.')
    expect(cabecalho.marcaSugerida).toBe('Ondas')
  })

  // O vNF alimenta o aviso de divergência entre a soma das linhas e a nota:
  // lido errado, vira nulo e o aviso some sem erro nenhum.
  it('lê o valor total da nota', () => {
    expect(cabecalho.valorTotal).toBe(3288.6)
  })

  it('não trata razão social como palpite confiável', () => {
    // Decisão fechada: "ONDAS IND.E COM…" vende como Greenish. O nome derivado
    // da razão social é oferecido, nunca pré-preenchido.
    expect(cabecalho.marcaConfiavel).toBe(false)
  })

  it('recusa XML que não é NF-e, em vez de devolver nota vazia', () => {
    expect(() => parsearNotaXml('<?xml version="1.0"?><outra/>')).toThrow(/NF-e/i)
  })

  it('aceita nota de um item só, onde <det> não vem como lista', () => {
    const umItem = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ONDAS IND.E COM.DE CONFECCOES LTDA.</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN><xProd>CAMISETA P</xProd>
<NCM>61091000</NCM><qCom>2.0000</qCom><vUnCom>10.00</vUnCom><vProd>20.00</vProd></prod></det>
<total><ICMSTot><vNF>20.00</vNF></ICMSTot></total>
</infNFe></NFe></nfeProc>`
    const r = parsearNotaXml(umItem)
    expect(r.itens).toHaveLength(1)
    expect(r.itens[0].codigoBarras).toBe('7891234567895')
  })

  it('trata SEM GTIN como ausência de código, caindo em cEANTrib', () => {
    const semGtin = `<?xml version="1.0" encoding="UTF-8"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>SEM GTIN</cEAN><cEANTrib>7891234567895</cEANTrib>
<xProd>CAMISETA P</xProd><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
<det nItem="2"><prod><cProd>X2</cProd><cEAN>SEM GTIN</cEAN><cEANTrib>SEM GTIN</cEANTrib>
<xProd>CAMISETA M</xProd><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
</infNFe></NFe>`
    const r = parsearNotaXml(semGtin)
    expect(r.itens[0].codigoBarras).toBe('7891234567895')
    expect(r.itens[1].codigoBarras).toBeNull()
  })

  it('rejeita item com vUnCom ausente ou inválido', () => {
    const semValorUnit = `<?xml version="1.0" encoding="UTF-8"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN>
<xProd>CAMISETA P</xProd><qCom>1.0000</qCom><vUnCom>abc</vUnCom><vProd>10.00</vProd></prod></det>
</infNFe></NFe>`
    expect(() => parsearNotaXml(semValorUnit)).toThrow(/valor unitário inválido/)
  })

  it('rejeita item com vProd ausente ou inválido', () => {
    const semValorTotal = `<?xml version="1.0" encoding="UTF-8"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN>
<xProd>CAMISETA P</xProd><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd></vProd></prod></det>
</infNFe></NFe>`
    expect(() => parsearNotaXml(semValorTotal)).toThrow(/valor total inválido/)
  })

  it('rejeita item com qCom ausente ou inválido', () => {
    const semQuantidade = `<?xml version="1.0" encoding="UTF-8"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN>
<xProd>CAMISETA P</xProd><qCom>xyz</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
</infNFe></NFe>`
    expect(() => parsearNotaXml(semQuantidade)).toThrow(/quantidade inválida/)
  })

  it('rejeita item com descricao ausente', () => {
    const semDescricao = `<?xml version="1.0" encoding="UTF-8"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN>
<xProd></xProd><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
</infNFe></NFe>`
    expect(() => parsearNotaXml(semDescricao)).toThrow(/descrição ausente/)
  })
})

/** NF-e minima com um item so, para exercitar cada grupo de ICMS. */
function notaComIcms(grupoIcms: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc><NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
  <emit><xNome>FORNECEDOR TESTE LTDA</xNome><CNPJ>02851704000101</CNPJ></emit>
  <det nItem="1">
    <prod><cProd>X1</cProd><xProd>CAMISETA P</xProd><NCM>61091000</NCM>
      <cEAN>SEM GTIN</cEAN><qCom>1</qCom><vUnCom>50.00</vUnCom><vProd>50.00</vProd></prod>
    <imposto><ICMS>${grupoIcms}</ICMS></imposto>
  </det>
  <total><ICMSTot><vNF>50.00</vNF></ICMSTot></total>
</infNFe></NFe></nfeProc>`
}

describe('parsearNotaXml: aliquota de ICMS do item', () => {
  it('le o pICMS da nota real', () => {
    const { itens } = parsearNotaXml(xml)
    expect(itens.every((i) => i.icmsPercentual === 12)).toBe(true)
  })

  it('le o pICMS seja qual for o grupo de CST', () => {
    const { itens } = parsearNotaXml(
      notaComIcms('<ICMS00><orig>0</orig><CST>00</CST><vBC>50.00</vBC><pICMS>7.00</pICMS><vICMS>3.50</vICMS></ICMS00>'),
    )
    expect(itens[0].icmsPercentual).toBe(7)
  })

  it('devolve null quando o item nao tem aliquota nenhuma', () => {
    // CST 40: isenta. Nao ha o que abater da aliquota interna, entao nao ha
    // antecipacao a derivar — quem informa e o usuario.
    const { itens } = parsearNotaXml(
      notaComIcms('<ICMS40><orig>0</orig><CST>40</CST></ICMS40>'),
    )
    expect(itens[0].icmsPercentual).toBeNull()
  })

  it('devolve null quando a base de calculo e reduzida', () => {
    // Com pRedBC a carga efetiva nao e o pICMS cheio: 12% sobre base reduzida
    // em 30% pesa 8,4%, e a diferenca simples de aliquotas deixa de valer.
    const { itens } = parsearNotaXml(
      notaComIcms('<ICMS20><orig>0</orig><CST>20</CST><pRedBC>30.00</pRedBC><vBC>35.00</vBC><pICMS>12.00</pICMS><vICMS>4.20</vICMS></ICMS20>'),
    )
    expect(itens[0].icmsPercentual).toBeNull()
  })

  it('devolve null quando o imposto ja foi retido por substituicao', () => {
    // ST e outro regime: o fornecedor ja reteve com MVA e nao ha antecipacao
    // parcial a calcular por diferenca de aliquota.
    const { itens } = parsearNotaXml(
      notaComIcms('<ICMS10><orig>0</orig><CST>10</CST><vBC>50.00</vBC><pICMS>12.00</pICMS><vICMS>6.00</vICMS><vBCST>70.00</vBCST><pICMSST>20.00</pICMSST><vICMSST>8.00</vICMSST></ICMS10>'),
    )
    expect(itens[0].icmsPercentual).toBeNull()
  })
})
