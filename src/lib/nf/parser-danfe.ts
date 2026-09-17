import { numeroBr } from './numero'

export type ItemNota = {
  descricao: string
  quantidade: number
  valorUnitario: number
  valorTotal: number
  codigoProduto: string | null
  ncm: string | null
  codigoBarras: string | null
  icmsPercentual: number | null
}


const INICIO_ITEM = /^(\d{2})\s+(\d{4})\s+([A-Z]{2,3})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*(.*)$/
const REFERENCIA_PEDIDO = /^[A-Z]{2,}-\s?\w+$/
const OITO_DIGITOS = /^\d{8}$/
const DOIS_OITO_DIGITOS = /^(\d{8})\s+(\d{8})$/

const LINHA_LINX = /^([\s\S]*?)\s*(\d{8})\s+(\d{4})\s*(\d{3})?\s+([\d.,]+)\s+([\d.,]+)\s+[\d.,]+?(\d+\.\d{2})(\d+\.\d{2,10})(\d+\.\d{2,4})(PC|UN|CX|PAR|PR|JG|M2|M3|KG|DZ|L|RL|FD|KT|MIL|[A-Z]{2})([A-Z0-9_-]+)(.*)$/

export function parsearItensDanfe(texto: string): ItemNota[] {
  const itensColunas = parsearItensColunas(texto)
  if (itensColunas.length > 0) return itensColunas

  return parsearItensLinx(texto)
}

function parsearItensColunas(texto: string): ItemNota[] {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim())
  const itens: ItemNota[] = []

  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(INICIO_ITEM)
    if (!m) continue

    const quantidade = numeroBr(m[4])
    const valorUnitario = numeroBr(m[5])
    const valorTotal = numeroBr(m[6])
    if (quantidade === null || valorUnitario === null || valorTotal === null) continue

    const partes: string[] = []
    const inicioDescricao = m[7].replace(/^[\d.,\s]+/, '').trim()
    if (inicioDescricao) partes.push(inicioDescricao)

    const codigos: string[] = []

    for (let j = i + 1; j < linhas.length; j++) {
      const linha = linhas[j]

      if (!linha || INICIO_ITEM.test(linha)) break
      if (REFERENCIA_PEDIDO.test(linha)) continue

      const doisCodigos = linha.match(DOIS_OITO_DIGITOS)
      if (doisCodigos) {
        codigos.push(doisCodigos[1], doisCodigos[2])
        i = j
        break
      }

      if (OITO_DIGITOS.test(linha)) {
        codigos.push(linha)
        if (codigos.length === 2) { i = j; break }
        continue
      }

      // Um pedaço de descrição só pode aparecer antes dos códigos.
      if (codigos.length === 0) partes.push(linha)
      else break
    }

    const descricao = partes.join(' ').replace(/\s+/g, ' ').trim()
    if (!descricao) continue

    itens.push({
      descricao,
      quantidade,
      valorUnitario,
      valorTotal,
      codigoProduto: codigos[0] ?? null,
      ncm: codigos[1] ?? null,
      codigoBarras: null,
      icmsPercentual: null,
    })
  }

  return itens
}

function parsearItensLinx(texto: string): ItemNota[] {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim())
  const itens: ItemNota[] = []

  const inicioTabela = linhas.findIndex((l) => /DADOS DOS? PRODUTOS?/i.test(l))
  if (inicioTabela === -1) return []

  let descricaoPendente: string[] = []

  for (let i = inicioTabela + 1; i < linhas.length; i++) {
    const linha = linhas[i]
    if (!linha) continue

    // Fim da tabela de produtos
    if (/DADOS ADICIONAIS|INFORMAÇÕES COMPLEMENTARES|CÁLCULO DO ISSQN|RESERVADO AO FISCO/i.test(linha)) {
      descricaoPendente = []
      continue
    }
    // Cabeçalho repetido em quebra de página
    if (/DANFE|Documento Auxiliar|CHAVE DE ACESSO|PROTOCOLO DE AUTORIZAÇÃO|CONTROLE DO FISCO|Page \d+ of \d+/i.test(linha)) {
      descricaoPendente = []
      continue
    }
    if (/^% IPI|CÓDIGO V\./i.test(linha)) {
      descricaoPendente = []
      continue
    }

    const m = linha.match(LINHA_LINX)
    if (m) {
      const parteDescLinha = m[1].trim()
      const descricaoCompleta = [...descricaoPendente, parteDescLinha].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
      descricaoPendente = []

      const ncm = m[2]
      const valorTotal = Number.parseFloat(m[7])
      const valorUnitario = Number.parseFloat(m[8])
      const quantidade = Number.parseFloat(m[9])
      let codigoProduto = m[11]

      // Sinais de quebra de linha do código de produto (ex: 'G' ou 'GG')
      if (i + 1 < linhas.length) {
        const prox = linhas[i + 1]
        const sufixoCod = prox.match(/^([A-Z0-9]+)$/)
        if (sufixoCod && prox.length <= 4) {
          codigoProduto += sufixoCod[1]
          i++
        }
      }

      if (descricaoCompleta && quantidade > 0) {
        itens.push({
          descricao: descricaoCompleta,
          quantidade,
          valorUnitario,
          valorTotal,
          codigoProduto,
          ncm,
          codigoBarras: null,
          icmsPercentual: null,
        })
      }
    } else {
      if (!/^[\d.,\s]+$/.test(linha) && !/^\d+$/.test(linha)) {
        descricaoPendente.push(linha)
      }
    }
  }

  return itens
}
