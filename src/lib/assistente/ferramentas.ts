import type { FunctionDeclaration } from '@google/genai'

/**
 * Ferramentas de ESCRITA. Nenhuma delas escreve: cada uma monta uma proposta
 * que a pessoa confirma na tela. Estão separadas por nome porque o loop de
 * conversa precisa saber qual caminho seguir — executar (leitura) ou propor.
 */
const NOMES_ESCRITA = [
  'propor_edicao_cadastro',
  'propor_ajuste_saldo',
  'propor_exclusao',
  'propor_entrada',
  'propor_distribuicao',
  'propor_fusao',
  'propor_desfazer',
  'propor_custo_estimado',
] as const

const LEITURA: FunctionDeclaration[] = [
  {
    name: 'buscar_pecas',
    description:
      'Busca peças do estoque por filtro. Use SEMPRE antes de propor qualquer mudança, '
      + 'para saber exatamente quais peças existem e quais ids elas têm. Sem filtro, '
      + 'devolve o estoque inteiro.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        marca: { type: 'string', description: 'Nome da marca, sem diferenciar acento ou caixa' },
        tipo: { type: 'string', description: 'Nome do tipo de peça (ex.: Shorts, Camiseta)' },
        tamanho: { type: 'string', description: 'P, M, G, GG, UNICO ou numeração' },
        precoMin: { type: 'number' },
        precoMax: { type: 'number' },
        semModelo: { type: 'boolean', description: 'Só peças com o campo modelo vazio' },
        pendenteTamanho: { type: 'boolean', description: 'Só grades sortidas ainda não distribuídas' },
      },
    },
  },
  {
    name: 'listar_marcas',
    description: 'Todas as marcas cadastradas, com id e nome.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'listar_tipos',
    description: 'Todos os tipos de peça cadastrados, com id e nome.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'listar_operacoes_recentes',
    description:
      'Últimas mudanças aplicadas pelo assistente, com id, resumo e se ainda podem ser '
      + 'desfeitas. Use quando a pessoa pedir para desfazer algo.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'listar_pecas_sem_custo',
    description:
      'Peças que foram cadastradas fora de nota fiscal e nunca receberam custo — as da '
      + 'arara. Devolve id, marca, tipo, tamanho, preço e saldo. Use antes de '
      + 'propor_custo_estimado. Peça que veio de nota não aparece aqui: ela já tem custo '
      + 'real.',
    parametersJsonSchema: { type: 'object', properties: {} },
  },
  {
    name: 'pesquisar_na_web',
    description:
      'Pesquisa na web. Use para informação de mercado que não está no estoque (ex.: preço '
      + 'praticado por outras lojas). O resultado é informativo e sempre vem com as fontes: '
      + 'nunca trate um número da web como se fosse dado da loja.',
    parametersJsonSchema: {
      type: 'object',
      properties: { consulta: { type: 'string' } },
      required: ['consulta'],
    },
  },
]

const ESCRITA: FunctionDeclaration[] = [
  {
    name: 'propor_edicao_cadastro',
    description:
      'Propõe corrigir marca, tipo e/ou preço das peças informadas. NÃO aplica nada: '
      + 'a pessoa vê a lista e confirma. Informe só os campos que mudam.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        itemIds: { type: 'array', items: { type: 'string' }, description: 'ids vindos de buscar_pecas' },
        marcaId: { type: 'string' },
        marcaNome: { type: 'string', description: 'Nome da marca nova, para exibir na confirmação' },
        tipoId: { type: 'string' },
        tipoNome: { type: 'string', description: 'Nome do tipo novo, para exibir na confirmação' },
        preco: { type: 'number' },
      },
      required: ['itemIds'],
    },
  },
  {
    name: 'propor_ajuste_saldo',
    description:
      'Propõe corrigir a quantidade em estoque das peças informadas. NÃO aplica nada. '
      + 'Saldo 0 tira a peça do cadastro.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        itemIds: { type: 'array', items: { type: 'string' } },
        novoSaldo: { type: 'integer', minimum: 0 },
      },
      required: ['itemIds', 'novoSaldo'],
    },
  },
  {
    name: 'propor_exclusao',
    description:
      'Propõe tirar as peças do cadastro. NÃO aplica nada. É reversível: a peça volta '
      + 'com o saldo que tinha.',
    parametersJsonSchema: {
      type: 'object',
      properties: { itemIds: { type: 'array', items: { type: 'string' } } },
      required: ['itemIds'],
    },
  },
  {
    name: 'propor_entrada',
    description:
      'Propõe cadastrar peça nova com quantidade. NÃO aplica nada. Use listar_marcas e '
      + 'listar_tipos antes, para pegar os ids corretos.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        marcaId: { type: 'string' },
        tipoId: { type: 'string' },
        marcaNome: { type: 'string' },
        tipoNome: { type: 'string' },
        tamanho: { type: 'string' },
        preco: { type: 'number' },
        quantidade: { type: 'integer', minimum: 1 },
      },
      required: ['marcaId', 'tipoId', 'preco', 'quantidade'],
    },
  },
  {
    name: 'propor_distribuicao',
    description:
      'Propõe distribuir uma grade sortida em tamanhos reais. NÃO aplica nada. ATENÇÃO: '
      + 'depois de aplicada NÃO tem desfazer.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        itemId: { type: 'string' },
        distribuicao: {
          type: 'array',
          items: {
            type: 'object',
            properties: { tamanho: { type: 'string' }, quantidade: { type: 'integer' } },
            required: ['tamanho', 'quantidade'],
          },
        },
      },
      required: ['itemId', 'distribuicao'],
    },
  },
  {
    name: 'propor_fusao',
    description:
      'Propõe juntar duas marcas ou dois tipos duplicados. NÃO aplica nada. ATENÇÃO: '
      + 'depois de aplicada NÃO tem desfazer.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        alvo: { type: 'string', enum: ['marca', 'tipo'] },
        origemId: { type: 'string', description: 'O que vai desaparecer' },
        destinoId: { type: 'string', description: 'O que fica' },
        origemNome: { type: 'string' },
        destinoNome: { type: 'string' },
      },
      required: ['alvo', 'origemId', 'destinoId'],
    },
  },
  {
    name: 'propor_custo_estimado',
    description:
      'Propõe preencher o custo das peças informadas com uma estimativa deduzida do '
      + 'preço de etiqueta. NÃO aplica nada e NÃO faz a conta: quem calcula é o '
      + 'servidor. Use só com ids vindos de listar_pecas_sem_custo. Sem custo a peça '
      + 'fica de fora do lucro do mês; com a estimativa ela entra, marcada como '
      + 'estimada. Só informe margem ou imposto se a pessoa disser os números.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        itemIds: { type: 'array', items: { type: 'string' } },
        margem: {
          type: 'number',
          description: 'Margem em %, se a pessoa informar. Padrão da loja: 125',
        },
        imposto: {
          type: 'number',
          description: 'Imposto em %, se a pessoa informar. Padrão da loja: 10',
        },
      },
      required: ['itemIds'],
    },
  },
  {
    name: 'propor_desfazer',
    description:
      'Propõe desfazer uma operação anterior. NÃO aplica nada. Use '
      + 'listar_operacoes_recentes antes para pegar o id.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        operacaoId: { type: 'string' },
        resumo: { type: 'string', description: 'Resumo da operação que será desfeita' },
      },
      required: ['operacaoId'],
    },
  },
]

export const FERRAMENTAS: FunctionDeclaration[] = [...LEITURA, ...ESCRITA]

type EsquemaParametros = {
  properties?: Record<string, { type?: string }>
  required?: string[]
}

const CONFERE_TIPO: Record<string, (valor: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  array: Array.isArray,
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
}

/**
 * Confere os argumentos contra o primeiro nível do esquema declarado —
 * obrigatórios e tipos — antes de qualquer uso.
 *
 * A API do Gemini não valida o que o modelo manda: obrigatório pode faltar e
 * número pode vir como texto. Sem esta checagem, `Number(args.novoSaldo ?? 0)`
 * transformava a omissão numa proposta de saldo 0, que tira a peça do cadastro.
 * Lançando, o erro volta ao modelo, que pergunta ou refaz a chamada.
 */
export function validarArgumentos(nome: string, args: Record<string, unknown> | undefined): void {
  const declaracao = FERRAMENTAS.find((f) => f.name === nome)
  if (!declaracao) throw new Error(`Ferramenta desconhecida: ${nome}`)
  const esquema = declaracao.parametersJsonSchema as EsquemaParametros
  const recebidos = args ?? {}

  const problemas = [
    ...(esquema.required ?? []).filter((campo) => recebidos[campo] == null).map((campo) => `falta ${campo}`),
    ...Object.entries(recebidos).flatMap(([campo, valor]) => {
      const tipo = esquema.properties?.[campo]?.type
      if (!tipo || valor == null) return []
      const confere = CONFERE_TIPO[tipo]
      if (!confere) throw new Error(`Esquema de ${nome} usa tipo sem conferência: ${tipo}`)
      return confere(valor) ? [] : [`${campo} deveria ser ${tipo}`]
    }),
  ]
  if (problemas.length > 0) throw new Error(`Argumentos inválidos para ${nome}: ${problemas.join('; ')}.`)
}

export function ehEscrita(nome: string): boolean {
  return (NOMES_ESCRITA as readonly string[]).includes(nome)
}
