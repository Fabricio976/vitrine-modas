import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { extrairNota } from '@/lib/nf'

const bytesDe = (s: string) => new TextEncoder().encode(s)
const xmlOndas = readFileSync('tests/fixtures/nfe-ondas.xml')

describe('extrairNota — detecção de formato', () => {
  it('lê XML sem passar pela IA', async () => {
    const r = await extrairNota(new Uint8Array(xmlOndas))
    expect(r.itens).toHaveLength(40)
    expect(r.viaIa).toBe(false)
  })

  it('aceita XML com BOM e espaço antes do prólogo', async () => {
    const comBom = '﻿\n  ' + xmlOndas.toString('utf-8')
    const r = await extrairNota(bytesDe(comBom))
    expect(r.itens).toHaveLength(40)
  })

  it('respeita o encoding declarado no prólogo', async () => {
    // Latin-1: "BIQUÍNI" em ISO-8859-1 tem o Í como byte 0xCD, que decodificado
    // como UTF-8 viraria caractere de substituição e quebraria o casamento de
    // tipo de peça na conferência.
    const latin = `<?xml version="1.0" encoding="ISO-8859-1"?>
<NFe><infNFe Id="NFe23260802851704000101550010001639251303693599">
<emit><CNPJ>02851704000101</CNPJ><xNome>ACME LTDA</xNome></emit>
<det nItem="1"><prod><cProd>X1</cProd><cEAN>7891234567895</cEAN><xProd>BIQUÍNI P</xProd>
<qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
</infNFe></NFe>`
    const bytes = Uint8Array.from(Buffer.from(latin, 'latin1'))
    const r = await extrairNota(bytes)
    expect(r.itens[0].descricao).toBe('BIQUÍNI P')
  })

  it('recusa arquivo que não é PDF nem XML, em vez de devolver zero itens', async () => {
    await expect(extrairNota(bytesDe('só um texto qualquer'))).rejects.toThrow(/PDF|XML/i)
  })
})
