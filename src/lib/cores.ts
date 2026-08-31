import { normalizar } from './texto'

// Vocabulário fixo, no mesmo espírito de TAMANHOS_LETRA em tamanhos.ts: cobre
// as cores reais vistas em notas do fornecedor Maresia/Sand Beach. Uma cor
// nova e desconhecida não quebra nada — só fica dentro do "modelo" em vez de
// ser removida, o mesmo comportamento de hoje (sem regressão).
const CORES_UMA_PALAVRA = [
  'PRETO', 'BRANCO', 'AZUL', 'VERMELHO', 'VERDE', 'AMARELO', 'ROXO', 'ROSA',
  'CINZA', 'MARROM', 'BEGE', 'DOURADO', 'PRATA', 'LARANJA', 'BORDO', 'CAQUI',
  'NUDE', 'BAUNILHA', 'CHUMBO', 'AREIA',
]

const CORES_DUAS_PALAVRAS = [
  'AZUL NAVY', 'CAFE EXTRAFORTE', 'AREIA SOFT', 'MARROM EXPRESSO', 'BORDO FIGO',
]

export function ehCor(txt: string): boolean {
  return CORES_UMA_PALAVRA.includes(normalizar(txt))
}

/**
 * Remove a cor do fim de uma lista de palavras (já sem tipo nem tamanho),
 * tentando primeiro um par de palavras (cor composta) e só depois uma só.
 * Sem cor reconhecida no fim, devolve a lista intacta.
 */
export function removerCorFinal(palavras: string[]): string[] {
  if (palavras.length >= 2) {
    const duasFinais = normalizar(palavras.slice(-2).join(' '))
    if (CORES_DUAS_PALAVRAS.includes(duasFinais)) return palavras.slice(0, -2)
  }

  if (palavras.length >= 1 && ehCor(palavras[palavras.length - 1])) {
    return palavras.slice(0, -1)
  }

  return palavras
}
