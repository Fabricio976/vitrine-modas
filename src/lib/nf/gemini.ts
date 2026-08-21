import { GoogleGenAI } from '@google/genai'
import type { ItemNota } from './parser-danfe'
import type { CabecalhoNota } from './cabecalho'

const ESQUEMA = {
  type: 'object',
  properties: {
    chaveAcesso: { type: 'string', description: 'Chave de acesso da NF-e, 44 dígitos, sem espaços' },
    emitente: { type: 'string', description: 'Razão social do emitente' },
    cnpj: { type: 'string', description: 'CNPJ do emitente, só dígitos' },
    marcaSugerida: { type: 'string', description: 'Marca das roupas, deduzida do emitente ou do e-mail' },
    valorTotal: { type: 'number', description: 'Valor total da nota' },
    itens: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          descricao: { type: 'string', description: 'Descrição do produto exatamente como na nota' },
          quantidade: { type: 'number' },
          valorUnitario: { type: 'number', description: 'Valor unitário, ponto como separador decimal' },
          valorTotal: { type: 'number' },
          codigoProduto: { type: 'string' },
          ncm: { type: 'string' },
        },
        required: ['descricao', 'quantidade', 'valorUnitario', 'valorTotal'],
      },
    },
  },
  required: ['itens'],
}

const INSTRUCAO = `Você recebe o PDF de uma DANFE (nota fiscal eletrônica brasileira) de um
fornecedor de roupas. Extraia o cabeçalho e TODAS as linhas da tabela "DADOS DO PRODUTO/SERVIÇO".

Regras:
- Uma linha da tabela = um item. Não agrupe, não resuma, não omita nenhuma linha.
- "descricao" deve ser o texto do produto exatamente como impresso, unindo quebras de linha
  com um espaço. Não inclua código de pedido/referência (padrões como "XXXX-0000").
- Valores usam vírgula decimal na nota; devolva números com ponto decimal.
- "marcaSugerida" sai do domínio do e-mail do emitente ou da razão social. Se não der para
  deduzir, deixe vazio. Nunca invente.
- Se um campo não existir na nota, omita-o em vez de preencher com um palpite.`

/**
 * Caminho de exceção: só roda quando o parser determinístico não reconhece o
 * layout. O esquema fixo é o que torna isso seguro de consumir — venha o
 * layout que vier, o formato de volta é o mesmo que o parser produz, então
 * tudo daqui para frente ignora de onde os dados vieram.
 */
export async function extrairComGemini(
  pdf: Uint8Array,
): Promise<{ cabecalho: CabecalhoNota; itens: ItemNota[] }> {
  const chave = process.env.GEMINI_API_KEY
  if (!chave) throw new Error('GEMINI_API_KEY não configurada.')

  const ai = new GoogleGenAI({ apiKey: chave })

  const resposta = await ai.models.generateContent({
    model: 'gemini-3.6-flash',
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType: 'application/pdf', data: Buffer.from(pdf).toString('base64') } },
        { text: INSTRUCAO },
      ],
    }],
    config: { responseMimeType: 'application/json', responseSchema: ESQUEMA },
  })

  const bruto = JSON.parse(resposta.text ?? '{}')

  return {
    cabecalho: {
      chaveAcesso: bruto.chaveAcesso?.replace(/\D/g, '') || null,
      emitente: bruto.emitente || null,
      cnpj: bruto.cnpj?.replace(/\D/g, '') || null,
      marcaSugerida: bruto.marcaSugerida || null,
      valorTotal: typeof bruto.valorTotal === 'number' ? bruto.valorTotal : null,
    },
    itens: (bruto.itens ?? []).map((i: Record<string, unknown>) => ({
      descricao: String(i.descricao ?? ''),
      quantidade: Number(i.quantidade ?? 0),
      valorUnitario: Number(i.valorUnitario ?? 0),
      valorTotal: Number(i.valorTotal ?? 0),
      codigoProduto: i.codigoProduto ? String(i.codigoProduto) : null,
      ncm: i.ncm ? String(i.ncm) : null,
    })).filter((i: ItemNota) => i.descricao && i.quantidade > 0),
  }
}
