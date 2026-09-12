import { GoogleGenAI } from '@google/genai'
import type { ItemNota } from './parser-danfe'
import type { CabecalhoNota } from './cabecalho'

const ESQUEMA = {
  type: 'object',
  properties: {
    chaveAcesso: { type: 'string', description: 'Chave de acesso da NF-e, 44 dígitos, sem espaços' },
    emitente: { type: 'string', description: 'Razão social do emitente' },
    cnpj: { type: 'string', description: 'CNPJ do emitente, só dígitos' },
    marcaSugerida: { type: 'string', description: 'Nome comercial curto da marca — não a razão social jurídica completa' },
    marcaVeioDoEmail: {
      type: 'boolean',
      description: 'true somente se marcaSugerida foi lida do domínio do e-mail do emitente impresso na nota',
    },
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
- "marcaSugerida" é um nome comercial curto, nunca a razão social jurídica inteira:
  - Havendo e-mail do emitente, use o nome que aparece no domínio e devolva
    "marcaVeioDoEmail": true.
  - Senão, extraia da razão social só o nome próprio/fantasia, removendo tipo societário
    (LTDA, ME, EIRELI, S.A., S/A etc.), ramo genérico (IND., COM., INDÚSTRIA, COMÉRCIO,
    CONFECÇÕES, TÊXTIL etc.) e pontuação. Exemplo: "ONDAS IND.E COM.DE CONFECCOES LTDA."
    vira "Ondas". Devolva "marcaVeioDoEmail": false.
  - Se não sobrar nome próprio reconhecível depois de remover esses termos, deixe vazio.
- Copie a marca do que está IMPRESSO nesta nota e nada mais. Não use conhecimento
  próprio sobre a empresa, o CNPJ ou o mercado para deduzir sob qual marca ela vende:
  a razão social frequentemente não tem relação com o nome comercial, e um palpite
  errado aqui entra no estoque como marca errada. Na dúvida, deixe vazio.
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
      marcaConfiavel: bruto.marcaVeioDoEmail === true && Boolean(bruto.marcaSugerida),
      valorTotal: typeof bruto.valorTotal === 'number' ? bruto.valorTotal : null,
    },
    itens: (bruto.itens ?? []).map((i: Record<string, unknown>) => ({
      descricao: String(i.descricao ?? ''),
      quantidade: Number(i.quantidade ?? 0),
      valorUnitario: Number(i.valorUnitario ?? 0),
      valorTotal: Number(i.valorTotal ?? 0),
      codigoProduto: i.codigoProduto ? String(i.codigoProduto) : null,
      ncm: i.ncm ? String(i.ncm) : null,
      codigoBarras: null,
      // A IA le a representacao impressa; percentual de imposto nao entra no
      // schema de extracao de proposito, porque errar aqui vira custo errado.
      icmsPercentual: null,
    })).filter((i: ItemNota) => i.descricao && i.quantidade > 0),
  }
}
