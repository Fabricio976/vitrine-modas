import { numeroBr } from './numero'

export type ItemNota = {
  descricao: string
  quantidade: number
  valorUnitario: number
  valorTotal: number
  codigoProduto: string | null
  ncm: string | null
}

// CST, CFOP, unidade, quantidade, valor unitário, valor total, e depois o que o
// PDF colou atrás: mais números fiscais e o começo da descrição.
const INICIO_ITEM = /^(\d{2})\s+(\d{4})\s+([A-Z]{2,3})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*(.*)$/
const REFERENCIA_PEDIDO = /^[A-Z]{2,}-\s?\w+$/
const OITO_DIGITOS = /^\d{8}$/
// O PDF real cola os dois códigos numa linha só, separados por espaço; alguns
// exports os quebram em duas linhas. As duas formas precisam ser aceitas.
const DOIS_OITO_DIGITOS = /^(\d{8})\s+(\d{8})$/

export function parsearItensDanfe(texto: string): ItemNota[] {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim())
  const itens: ItemNota[] = []

  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(INICIO_ITEM)
    if (!m) continue

    const quantidade = numeroBr(m[4])
    const valorUnitario = numeroBr(m[5])
    const valorTotal = numeroBr(m[6])
    if (quantidade === null || valorUnitario === null || valorTotal === null) continue

    // Remove os números fiscais que ficaram colados na descrição:
    // "...0,000 0,00CAMISETA SILK LOWKEY" -> "CAMISETA SILK LOWKEY"
    const partes: string[] = []
    const inicioDescricao = m[7].replace(/^[\d.,\s]+/, '').trim()
    if (inicioDescricao) partes.push(inicioDescricao)

    const codigos: string[] = []

    // As linhas de continuação seguem até o par código do produto / NCM fechar
    // o bloco.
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
    })
  }

  return itens
}
