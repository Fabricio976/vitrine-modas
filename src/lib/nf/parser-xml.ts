import { XMLParser } from 'fast-xml-parser'
import { marcaDaRazaoSocial, type CabecalhoNota } from './cabecalho'
import type { ItemNota } from './parser-danfe'

// parseTagValue: false mantem tudo como string. Sem isso o parser converteria
// cProd "10003273" em number e perderia zeros a esquerda de codigos que os
// tem; a conversao numerica fica explicita, campo a campo.
// isArray em `det`: numa nota de um item so o parser devolveria um objeto, e
// a nota inteira importaria como zero itens sem ninguem reclamar.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
  isArray: (_nome, jpath) => String(jpath).endsWith('.det'),
})

export function parsearNotaXml(xml: string): {
  cabecalho: CabecalhoNota
  itens: ItemNota[]
} {
  const raiz = parser.parse(xml)
  const infNFe = raiz?.nfeProc?.NFe?.infNFe ?? raiz?.NFe?.infNFe

  if (!infNFe) {
    throw new Error('Este XML não é uma NF-e: não encontrei <infNFe>.')
  }

  const dets: unknown[] = Array.isArray(infNFe.det) ? infNFe.det : []

  const itens: ItemNota[] = dets.map((det, idx) => {
    const detObj = det as { '@_nItem'?: string; prod?: Record<string, unknown>; imposto?: unknown }
    const prodObj = detObj.prod ?? {}
    const nItem = detObj['@_nItem'] ?? String(idx + 1)
    const cProd = texto(prodObj.cProd)
    // Todo erro deste item aponta para a mesma linha da nota impressa.
    const ondeNaNota = `Item ${nItem}${cProd ? ` (cProd: ${cProd})` : ''}`

    const descricao = texto(prodObj.xProd)
    if (!descricao) {
      throw new Error(`${ondeNaNota}: descrição ausente ou vazia.`)
    }

    const quantidade = numeroOuNulo(prodObj.qCom)
    if (quantidade === null || quantidade <= 0) {
      throw new Error(`${ondeNaNota}: quantidade inválida ou ausente (qCom="${prodObj.qCom}").`)
    }

    const valorUnitario = numeroOuNulo(prodObj.vUnCom)
    if (valorUnitario === null) {
      throw new Error(`${ondeNaNota}: valor unitário inválido ou ausente (vUnCom="${prodObj.vUnCom}").`)
    }

    const valorTotal = numeroOuNulo(prodObj.vProd)
    if (valorTotal === null) {
      throw new Error(`${ondeNaNota}: valor total inválido ou ausente (vProd="${prodObj.vProd}").`)
    }

    return {
      descricao,
      quantidade,
      valorUnitario,
      valorTotal,
      codigoProduto: cProd,
      ncm: texto(prodObj.NCM),
      codigoBarras: gtin(prodObj.cEAN) ?? gtin(prodObj.cEANTrib),
      icmsPercentual: icmsDoItem(detObj.imposto),
    }
  })

  const razaoSocial = texto(infNFe.emit?.xNome)

  return {
    cabecalho: {
      chaveAcesso: chaveDoId(infNFe['@_Id']),
      emitente: razaoSocial,
      cnpj: texto(infNFe.emit?.CNPJ)?.replace(/\D/g, '') ?? null,
      marcaSugerida: razaoSocial ? marcaDaRazaoSocial(razaoSocial) : null,
      // Nome tirado da razao social e palpite fraco por definicao — "ONDAS
      // IND.E COM.DE CONFECCOES LTDA." vende como Greenish. Quem resolve de
      // verdade e o CNPJ ja confirmado no banco, e isso acontece em
      // analisarUm, nao aqui.
      marcaConfiavel: false,
      valorTotal: numeroOuNulo(infNFe.total?.ICMSTot?.vNF),
    },
    itens,
  }
}

/**
 * Aliquota de ICMS que a nota recolheu para o estado de origem.
 *
 * E a partir dela que a conferencia deriva a antecipacao devida na entrada
 * (`antecipacaoIcms` em lib/preco), em vez de o usuario digitar o percentual
 * de cabeca a cada nota.
 *
 * Devolve `null` sempre que a diferenca simples de aliquotas deixa de valer,
 * porque nesses casos um numero plausivel e pior que numero nenhum — ele
 * gravaria custo errado sem nada na tela indicando:
 *
 * - sem `pICMS`: CST 40, 41, 50 e 60 (isenta, nao tributada, suspensao, ST ja
 *   retido) nao tem aliquota nenhuma para abater;
 * - com `pRedBC`: base reduzida, entao a carga efetiva nao e o `pICMS` cheio;
 * - com ST no item: o imposto ja foi retido com MVA pelo fornecedor e a
 *   entrada segue outro regime.
 *
 * Quando devolve `null` a tela pede o percentual ao usuario, dizendo o motivo.
 */
function icmsDoItem(imposto: unknown): number | null {
  const grupo = (imposto as { ICMS?: unknown } | undefined)?.ICMS
  if (typeof grupo !== 'object' || grupo === null) return null

  // O layout da NF-e poe um unico filho dentro de <ICMS>, nomeado pelo CST
  // (ICMS00, ICMS20, ICMSSN101...). Qual deles veio nao importa aqui; importa
  // se ele traz aliquota utilizavel.
  const dados = Object.values(grupo as Record<string, unknown>).find(
    (v): v is Record<string, unknown> => typeof v === 'object' && v !== null,
  )
  if (!dados) return null

  if (dados.pRedBC !== undefined) return null
  if (dados.pICMSST !== undefined || dados.vICMSST !== undefined) return null

  return numeroOuNulo(dados.pICMS)
}

function texto(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const limpo = v.replace(/\s+/g, ' ').trim()
  return limpo === '' ? null : limpo
}

function numeroOuNulo(v: unknown): number | null {
  const s = texto(v)
  if (s === null) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

// "SEM GTIN" e o preenchimento oficial para produto sem codigo de barras
// registrado. E ausencia de dado de verdade, nao falha escondida: o item
// importa normalmente, apenas sem vinculo automatico.
function gtin(v: unknown): string | null {
  const s = texto(v)
  if (s === null || /^SEM\s*GTIN$/i.test(s)) return null
  return s
}

/**
 * O Id do infNFe e "NFe" + os 44 digitos da chave de acesso.
 *
 * Um Id ausente e estado possivel; devolver null desliga a guarda de duplicata
 * de forma consciente. Um Id presente mas malformado nao e: significa arquivo
 * corrompido, e engolir isso desligaria a mesma guarda em silencio — a nota
 * entraria duas vezes sem ninguem ver.
 */
function chaveDoId(v: unknown): string | null {
  const bruto = texto(v)
  if (bruto === null) return null

  const chave = bruto.replace(/^NFe/i, '')
  if (!/^\d{44}$/.test(chave)) {
    throw new Error(`Chave de acesso inválida no XML: "${bruto}".`)
  }
  return chave
}
