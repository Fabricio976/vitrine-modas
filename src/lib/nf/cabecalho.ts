import { numeroBr } from './numero'
import { normalizar } from '@/lib/texto'

export type CabecalhoNota = {
  chaveAcesso: string | null
  emitente: string | null
  cnpj: string | null
  marcaSugerida: string | null
  /**
   * A nota nem sempre diz a marca. `true` significa que o palpite veio do
   * domínio do e-mail do emitente — escolha do próprio fornecedor, então erra
   * pouco. `false` significa que foi deduzido da razão social, que só coincide
   * com o nome comercial por sorte: "ONDAS IND.E COM.DE CONFECCOES LTDA."
   * vende como Greenish. Quem consome usa isso para decidir se pré-preenche o
   * campo ou se apenas oferece a sugestão.
   */
  marcaConfiavel: boolean
  valorTotal: number | null
}

// Provedor de e-mail gratuito não diz nada sobre a marca.
const DOMINIOS_GENERICOS = new Set([
  'gmail', 'hotmail', 'outlook', 'yahoo', 'uol', 'bol', 'terra', 'live', 'icloud',
])

// Tipo societário nunca faz parte do nome comercial.
const TIPO_SOCIETARIO = /\s+(?:S[./]?\s?A|LTDA|EIRELI|EPP|MEI|ME|CIA|COMPANHIA)\b\.?/gi

// Ramo de atividade: onde ele começa, o nome próprio já acabou.
const RAMOS_GENERICOS = new Set([
  'IND', 'INDS', 'INDUSTRIA', 'INDUSTRIAS', 'INDUSTRIAL',
  'COM', 'COMERCIO', 'COMERCIAL', 'COMERCIALIZACAO',
  'CONFECCAO', 'CONFECCOES', 'TEXTIL', 'TEXTEIS',
  'MALHAS', 'MALHARIA', 'VESTUARIO', 'MODA', 'MODAS', 'ROUPAS',
  'DISTRIBUIDORA', 'DISTRIBUICAO', 'IMPORTACAO', 'EXPORTACAO',
  'IMPORTADORA', 'EXPORTADORA', 'IMP', 'EXP',
  'ARTIGOS', 'ARTEFATOS', 'FABRICA', 'FABRICACAO',
  'ATACADO', 'ATACADISTA', 'VAREJO', 'REPRESENTACOES',
])

const CONECTORES = new Set(['E', 'DE', 'DA', 'DO', 'DAS', 'DOS'])

export function parsearCabecalho(texto: string): CabecalhoNota {
  const emitente = extrairEmitente(texto)
  const marca = extrairMarca(texto, emitente)

  return {
    chaveAcesso: extrairChave(texto),
    emitente,
    cnpj: extrairCnpj(texto),
    marcaSugerida: marca.nome,
    marcaConfiavel: marca.confiavel,
    valorTotal: extrairValorTotal(texto),
  }
}

function extrairChave(texto: string): string | null {
  const aposRotulo = texto.match(/CHAVE DE ACESSO[\s\S]{0,80}?(\d{4}(?:\s*\d{4}){10})/i)
  if (aposRotulo) return aposRotulo[1].replace(/\s+/g, '')

  // O DANFE imprime a chave de 44 dígitos como onze grupos de quatro.
  const m = texto.match(/\b\d{4}(?:\s+\d{4}){10}/)
  if (m) return m[0].replace(/\s+/g, '')

  const cru = texto.match(/\b\d{44}\b/)
  return cru ? cru[0] : null
}

function extrairEmitente(texto: string): string | null {
  // "RECEBEMOS DE <razão social> OS PRODUTOS/SERVIÇOS" é texto obrigatório em
  // todo DANFE, o que faz dele o lugar mais confiável para ler o emitente.
  // [\s\S] em vez do flag /s: o alvo do tsconfig é ES2017, que não tem dotAll.
  const m = texto.match(/RECEBEMOS DE\s+([\s\S]+?)\s+OS PRODUTOS/i)
  return m ? m[1].replace(/\s+/g, ' ').trim() : null
}

function extrairCnpj(texto: string): string | null {
  const m = texto.match(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/)
  return m ? m[1].replace(/\D/g, '') : null
}

/**
 * Do sinal mais forte para o mais fraco: e-mail primeiro, razão social depois.
 *
 * Não há terceiro degrau de propósito. Perguntar a marca a um modelo de
 * linguagem foi testado com estas duas notas e ele respondeu "Ondas Biquínis"
 * e "Sand Beach" — ambos errados, ambos com alta confiança e fonte inventada.
 * O único sinal que de fato resolve o caso Greenish é o CNPJ que o usuário já
 * confirmou uma vez, e esse vive no banco, não aqui.
 */
function extrairMarca(
  texto: string,
  emitente: string | null,
): { nome: string | null; confiavel: boolean } {
  const porEmail = marcaDoEmail(texto)
  if (porEmail) return { nome: porEmail, confiavel: true }

  const porRazao = emitente ? marcaDaRazaoSocial(emitente) : null
  return { nome: porRazao, confiavel: false }
}

function marcaDoEmail(texto: string): string | null {
  const m = texto.match(/E-?MAIL:\s*\S+@([a-z0-9-]+)\./i)
  if (!m) return null

  const dominio = m[1].toLowerCase()
  if (DOMINIOS_GENERICOS.has(dominio)) return null

  return dominio.charAt(0).toUpperCase() + dominio.slice(1)
}

/**
 * Corta a razão social no primeiro termo de ramo e devolve o que veio antes.
 * Cortar (em vez de filtrar termo a termo) preserva a ordem das palavras e
 * evita colar pedaços soltos num nome que a nota nunca escreveu.
 */
export function marcaDaRazaoSocial(emitente: string): string | null {
  const semTipo = emitente.replace(TIPO_SOCIETARIO, '')
  const tokens = semTipo.split(/[^\p{L}\p{N}]+/u).filter(Boolean)

  const proprios: string[] = []
  for (const token of tokens) {
    if (RAMOS_GENERICOS.has(normalizar(token))) break
    proprios.push(token)
  }

  // "CASA DE MODAS" cortaria em MODAS e deixaria um "DE" pendurado.
  while (proprios.length > 0 && CONECTORES.has(normalizar(proprios[proprios.length - 1]))) {
    proprios.pop()
  }

  if (proprios.length === 0) return null

  return proprios.map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()).join(' ')
}

function extrairValorTotal(texto: string): number | null {
  // Padrão: "VALOR NOTA R$ 4.070,05"
  const m1 = texto.match(/VALOR NOTA\s*R\$\s*([\d.,]+)/i)
  if (m1) return numeroBr(m1[1])

  // Padrão DANFE: cabeçalho com linha de rótulos terminando em VALOR TOTAL DA NOTA.
  // A linha seguinte contém os valores na mesma ordem, sendo o último o total da nota.
  const linhas = texto.split(/\r?\n/)
  for (let i = 0; i < linhas.length; i++) {
    if (/VALOR TOTAL DA NOTA/i.test(linhas[i])) {
      for (let j = i + 1; j < Math.min(i + 5, linhas.length); j++) {
        const valores = linhas[j].match(/\b(\d+(?:\.\d{3})*,\d{2})\b/g)
        if (valores && valores.length > 0) {
          return numeroBr(valores[valores.length - 1])
        }
      }
    }
  }

  return null
}
