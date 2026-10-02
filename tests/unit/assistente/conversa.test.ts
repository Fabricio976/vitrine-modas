import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const generateContent = vi.fn()
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent } },
  FinishReason: { STOP: 'STOP' },
}))
vi.mock('@/lib/assistente/leitura', () => ({ executarLeitura: vi.fn() }))

import { executarLeitura } from '@/lib/assistente/leitura'
import { fonteFalsa } from './fonte-falsa'
import type { FonteDeDados } from '@/lib/assistente/fonte-dados'

const linha = (over = {}) => ({
  id: 'i1', marca: 'Maresia', marcaId: 'm1', tipo: 'Shorts', tipoId: 't1', modelo: null,
  tamanho: 'M', preco: 160, saldo: 2, pendenteTamanho: false, codigos: [], ...over,
})

// Como o SDK de verdade responde: o getter `functionCalls` lê as parts de
// candidates[0].content, então chamada de ferramenta sem esse content não existe.
const chamou = (...chamadas: { name: string; args?: Record<string, unknown>; id?: string }[]) => ({
  functionCalls: chamadas,
  candidates: [{ content: { role: 'model', parts: chamadas.map((functionCall) => ({ functionCall })) } }],
  text: '',
})

describe('conversarComGemini', () => {
  let dados: FonteDeDados

  beforeEach(() => {
    generateContent.mockReset()
    vi.mocked(executarLeitura).mockReset()
    // Só o estoque é declarado: o que a conversa ler além disso faz a fonte
    // falsa lançar, e o teste aponta o desvio em vez de passar por sorte.
    dados = fonteFalsa({ listarEstoque: vi.fn().mockResolvedValue([linha()]) })
    process.env.GEMINI_API_KEY = 'chave-de-teste'
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('executa a ferramenta de leitura e devolve a resposta final', async () => {
    generateContent
      .mockResolvedValueOnce(chamou({ name: 'buscar_pecas', args: { marca: 'Maresia' } }))
      .mockResolvedValueOnce({ functionCalls: [], text: 'Achei 3 peças da Maresia.' })
    vi.mocked(executarLeitura).mockResolvedValue({ pecas: [] })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    const r = await conversarComGemini([], 'quais peças da Maresia?', dados)

    expect(executarLeitura).toHaveBeenCalledWith('buscar_pecas', { marca: 'Maresia' }, dados)
    expect(r.resposta).toContain('3 peças')
    expect(r.propostas).toHaveLength(0)
  })

  // Sem isto, a ferramenta podia rodar e o resultado sumir no caminho: o modelo
  // responderia sem ter visto o estoque, e os outros testes seguiam verdes.
  it('devolve ao modelo o que a ferramenta de leitura achou', async () => {
    const achado = { pecas: [linha({ id: 'i9' })], total: 1 }
    vi.mocked(executarLeitura).mockResolvedValue(achado)

    const { resposta } = await propor(dados, 'buscar_pecas', { marca: 'Maresia' })

    expect(resposta).toEqual({ output: achado })
  })

  // A falha precisa chegar ao modelo (para ele explicar) E ao usuário. O que
  // não pode acontecer é virar "tudo certo" silencioso.
  it('devolve o erro da ferramenta ao modelo em vez de abortar a conversa', async () => {
    generateContent
      .mockResolvedValueOnce(chamou({ name: 'buscar_pecas', args: {} }))
      .mockResolvedValueOnce({ functionCalls: [], text: 'Não consegui ler o estoque agora.' })
    vi.mocked(executarLeitura).mockRejectedValue(
      new Error('Não foi possível carregar o estoque.'),
    )

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    const r = await conversarComGemini([], 'x', dados)

    const segunda = JSON.stringify(generateContent.mock.calls[1][0])
    expect(segunda).toContain('Não foi possível carregar o estoque.')
    expect(r.resposta).toContain('Não consegui')

    // Na chave `error`, que é a que a API define para falha de ferramenta:
    // com qualquer outro nome, o modelo recebe o erro como saída bem-sucedida.
    const devolvido = generateContent.mock.calls[1][0].contents
      .flatMap((c: { parts?: unknown[] }) => c.parts ?? [])
      .find((p: { functionResponse?: unknown }) => p.functionResponse)
    expect(devolvido.functionResponse.response).toHaveProperty('error')
  })

  it('ferramenta de escrita vira proposta e NÃO é executada', async () => {
    generateContent
      .mockResolvedValueOnce(chamou({
        name: 'propor_edicao_cadastro',
        args: { itemIds: ['i1'], tipoId: 't2', tipoNome: 'Boardshorts' },
      }))
      .mockResolvedValueOnce({ functionCalls: [], text: 'Preparei a mudança, confirme abaixo.' })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    const r = await conversarComGemini([], 'muda para boardshorts', dados)

    expect(r.propostas).toHaveLength(1)
    expect(r.propostas[0].acao).toBe('editar_cadastro')
    expect(r.propostas[0].itens[0]).toMatchObject({ de: 'Shorts', para: 'Boardshorts' })

    // executarLeitura nunca recebe uma ferramenta de escrita
    expect(executarLeitura).not.toHaveBeenCalledWith(
      'propor_edicao_cadastro', expect.anything(), expect.anything(),
    )

    // e o modelo é informado de que AGUARDA confirmação, nunca de que aplicou.
    // A asserção olha só a resposta da ferramenta: o prompt de sistema fala de
    // "aplicar" de propósito, para proibir o modelo de anunciar que aplicou.
    const contents = generateContent.mock.calls[1][0].contents
    const resposta = contents
      .flatMap((c: { parts?: unknown[] }) => c.parts ?? [])
      .find((p: { functionResponse?: unknown }) => p.functionResponse)

    expect(resposta.functionResponse.response).toMatchObject({
      output: { estado: 'proposta_apresentada' },
    })
    expect(JSON.stringify(resposta.functionResponse.response)).toMatch(/aguard|confirma/i)
    expect(JSON.stringify(resposta.functionResponse.response)).not.toMatch(/aplicad[ao]/i)
  })

  // Regressão pega em teste real contra a API: modelo que raciocina assina cada
  // functionCall, e remontar as parts à mão perdia a assinatura — a chamada
  // seguinte voltava 400 "missing a thought_signature".
  it('devolve o content do modelo intacto, preservando a assinatura de raciocínio', async () => {
    const contentAssinado = {
      role: 'model',
      parts: [{
        functionCall: { name: 'buscar_pecas', args: {} },
        thoughtSignature: 'assinatura-xyz',
      }],
    }
    generateContent
      .mockResolvedValueOnce({
        functionCalls: [{ name: 'buscar_pecas', args: {} }],
        candidates: [{ content: contentAssinado }],
        text: '',
      })
      .mockResolvedValueOnce({ functionCalls: [], candidates: [], text: 'pronto' })
    vi.mocked(executarLeitura).mockResolvedValue({ pecas: [] })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await conversarComGemini([], 'x', dados)

    const enviado = JSON.stringify(generateContent.mock.calls[1][0].contents)
    expect(enviado).toContain('assinatura-xyz')
  })

  // Sem o id, duas chamadas da MESMA ferramenta na mesma volta ficam
  // indistinguíveis pelo nome e o modelo pode cruzar os dois resultados.
  it('casa cada resposta de ferramenta com o id da chamada', async () => {
    generateContent
      .mockResolvedValueOnce(chamou(
        { id: 'c1', name: 'buscar_pecas', args: { marca: 'Maresia' } },
        { id: 'c2', name: 'buscar_pecas', args: { marca: 'Hang Loose' } },
      ))
      .mockResolvedValueOnce({ functionCalls: [], text: 'achei' })
    vi.mocked(executarLeitura).mockResolvedValue({ pecas: [] })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await conversarComGemini([], 'x', dados)

    const ids = generateContent.mock.calls[1][0].contents
      .flatMap((c: { parts?: unknown[] }) => c.parts ?? [])
      .filter((p: { functionResponse?: unknown }) => p.functionResponse)
      .map((p: { functionResponse: { id?: string } }) => p.functionResponse.id)

    expect(ids).toEqual(['c1', 'c2'])
  })

  // Antes isto virava balão vazio na tela: o assistente "respondia" nada e a
  // pessoa achava que ele tinha ignorado o pedido, sem rastro em lugar nenhum.
  it('estoura quando o filtro do modelo barra o pedido, em vez de responder vazio', async () => {
    generateContent.mockResolvedValue({
      functionCalls: [],
      text: '',
      promptFeedback: { blockReason: 'SAFETY', blockReasonMessage: 'bloqueado' },
    })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow(/barrado pelo filtro.*SAFETY/i)
  })

  it('estoura quando o modelo para no limite de tokens sem escrever nada', async () => {
    generateContent.mockResolvedValue({
      functionCalls: [], text: '', candidates: [{ finishReason: 'MAX_TOKENS' }],
    })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow(/MAX_TOKENS/)
  })

  it('para no teto de iterações em vez de rodar para sempre', async () => {
    generateContent.mockResolvedValue(chamou({ name: 'buscar_pecas', args: {} }))
    vi.mocked(executarLeitura).mockResolvedValue({ pecas: [] })

    const { conversarComGemini, MAX_ITERACOES } = await import('@/lib/assistente/conversa')
    const r = await conversarComGemini([], 'x', dados)

    expect(generateContent).toHaveBeenCalledTimes(MAX_ITERACOES)
    expect(r.resposta).toMatch(/não consegui concluir/i)
  })

  // Resposta crua de propósito: é o estado que o SDK não produz. Remontar o
  // turno à mão perderia a assinatura de raciocínio e o próximo turno voltaria 400.
  it('estoura quando o modelo pede ferramenta sem devolver o turno, em vez de remontá-lo', async () => {
    generateContent
      .mockResolvedValueOnce({ functionCalls: [{ name: 'buscar_pecas', args: {} }], candidates: [], text: '' })
      .mockResolvedValueOnce({ functionCalls: [], text: 'ok' })
    vi.mocked(executarLeitura).mockResolvedValue({ pecas: [] })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow(/turno/)
  })

  it('propaga falha da API do Gemini', async () => {
    generateContent.mockRejectedValue(new Error('500 internal'))

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow('500')
  })

  // Modelo congestionado tira a loja do ar por um motivo que não é dela.
  it('cai para o modelo reserva quando o principal está congestionado', async () => {
    generateContent
      .mockRejectedValueOnce(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'))
      .mockResolvedValueOnce({ functionCalls: [], candidates: [], text: 'respondi no reserva' })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    const { MODELOS_GEMINI } = await import('@/lib/ia')
    const r = await conversarComGemini([], 'x', dados)

    expect(r.resposta).toBe('respondi no reserva')
    expect(generateContent.mock.calls[0][0].model).toBe(MODELOS_GEMINI[0])
    expect(generateContent.mock.calls[1][0].model).toBe(MODELOS_GEMINI[1])
  })

  // O limite do fallback: ele existe para contornar indisponibilidade, não para
  // dar segunda chance a um erro nosso. Um 400 tem que estourar na primeira.
  it('NÃO troca de modelo em erro de argumento', async () => {
    generateContent.mockRejectedValue(
      new Error('{"error":{"code":400,"status":"INVALID_ARGUMENT"}}'),
    )

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow('400')
    expect(generateContent).toHaveBeenCalledTimes(1)
  })

  it('reclama quando nenhum modelo responde', async () => {
    generateContent.mockRejectedValue(new Error('{"error":{"code":503}}'))

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow(/nenhum modelo respondeu/i)
  })

  // O orçamento é da REQUISIÇÃO inteira (a Edge Function tem 150s antes de o
  // Supabase devolver 504 sozinho), repartido entre os modelos da fila. Sem o
  // teto do primeiro, um modelo lento engole tudo e o reserva — que existe
  // justamente para salvar a conversa — nunca chega a ser tentado.
  it('não tenta o reserva quando o primeiro já consumiu o orçamento', async () => {
    let relogio = 0
    vi.spyOn(Date, 'now').mockImplementation(() => relogio)

    generateContent.mockImplementationOnce(() => {
      relogio = 141_000 // estourou o orçamento inteiro dentro da primeira tentativa
      return Promise.reject(new Error('{"error":{"code":503}}'))
    })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await expect(conversarComGemini([], 'x', dados)).rejects.toThrow(/nenhum modelo respondeu/i)

    expect(generateContent).toHaveBeenCalledTimes(1)
  })

  it('dá ao reserva o tempo que sobrou quando o primeiro falha na hora', async () => {
    let relogio = 0
    vi.spyOn(Date, 'now').mockImplementation(() => relogio)
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    generateContent
      .mockImplementationOnce(() => {
        relogio = 900 // 503 imediato: quase nada do orçamento foi gasto
        return Promise.reject(new Error('{"error":{"code":503}}'))
      })
      .mockResolvedValueOnce({ functionCalls: [], candidates: [], text: 'respondi no reserva' })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    const r = await conversarComGemini([], 'x', dados)

    expect(r.resposta).toBe('respondi no reserva')
    expect(generateContent).toHaveBeenCalledTimes(2)
    expect(timeout).toHaveBeenNthCalledWith(2, 139_100) // 140s de orçamento - 0,9s gastos no primeiro
  })

  it('manda o histórico anterior junto', async () => {
    generateContent.mockResolvedValue({ functionCalls: [], text: 'ok' })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await conversarComGemini(
      [{ papel: 'usuario', texto: 'oi' }, { papel: 'assistente', texto: 'olá' }],
      'e agora?',
      dados,
    )

    const enviado = JSON.stringify(generateContent.mock.calls[0][0])
    expect(enviado).toContain('oi')
    expect(enviado).toContain('olá')
    expect(enviado).toContain('e agora?')
  })

  it('o primeiro modelo tem teto de 90s e o reserva herda o resto do orçamento', async () => {
    let relogio = 0
    vi.spyOn(Date, 'now').mockImplementation(() => relogio)
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    generateContent
      .mockImplementationOnce(() => {
        relogio = 900
        return Promise.reject(new Error('{"error":{"code":503}}'))
      })
      .mockResolvedValueOnce({ functionCalls: [], candidates: [], text: 'respondi no reserva' })

    const { conversarComGemini } = await import('@/lib/assistente/conversa')
    await conversarComGemini([], 'x', dados)

    // 90s de teto no primeiro; o reserva fica com 140s - 0,9s já gastos.
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([90_000, 139_100])
    expect(generateContent.mock.calls[0][0].config.abortSignal).toBe(timeout.mock.results[0].value)
    expect(generateContent.mock.calls[1][0].config.abortSignal).toBe(timeout.mock.results[1].value)
  })
})

// Uma ferramenta por conversa; devolve as propostas e a resposta que
// a ferramenta deu ao modelo (onde aparece o `error` quando a proposta é recusada).
async function propor(dados: FonteDeDados, nome: string, args: Record<string, unknown>) {
  generateContent
    .mockResolvedValueOnce(chamou({ name: nome, args }))
    .mockResolvedValueOnce({ functionCalls: [], text: 'ok' })

  const { conversarComGemini } = await import('@/lib/assistente/conversa')
  const { propostas } = await conversarComGemini([], 'x', dados)
  const resposta = generateContent.mock.calls[1][0].contents
    .flatMap((c: { parts?: unknown[] }) => c.parts ?? [])
    .find((p: { functionResponse?: unknown }) => p.functionResponse)
    .functionResponse.response
  return { propostas, resposta }
}

// Estoque de 3 peças com marca e tipo cruzados: com uma peça só, "filtra pelos
// ids do modelo" e "pega o estoque inteiro" davam a mesma proposta.
describe('montagem da proposta a partir da ferramenta', () => {
  const ESTOQUE = [
    linha({ id: 'i1', marcaId: 'm1', tipoId: 't1', saldo: 2 }),
    linha({ id: 'i2', marcaId: 'm1', tipoId: 't2', tipo: 'Camiseta', saldo: 4 }),
    linha({ id: 'i3', marcaId: 'm2', marca: 'Hang Loose', tipoId: 't1', saldo: 1 }),
  ]
  const MARCAS = [{ id: 'm1', nome: 'Maresia' }, { id: 'm2', nome: 'Hang Loose' }]
  const TIPOS = [{ id: 't1', nome: 'Shorts' }, { id: 't2', nome: 'Camiseta' }]

  let dados: FonteDeDados

  beforeEach(() => {
    generateContent.mockReset()
    vi.mocked(executarLeitura).mockReset()
    process.env.GEMINI_API_KEY = 'chave-de-teste'
    dados = fonteFalsa({
      listarEstoque: vi.fn().mockResolvedValue(ESTOQUE),
      listarMarcas: vi.fn().mockResolvedValue(MARCAS),
      listarTipos: vi.fn().mockResolvedValue(TIPOS),
    })
  })

  it('ajuste de saldo pega só as peças que o modelo escolheu', async () => {
    const { propostas } = await propor(dados, 'propor_ajuste_saldo', { itemIds: ['i1', 'i3'], novoSaldo: 5 })

    expect(propostas[0].payload).toEqual([
      { itemId: 'i1', novoSaldo: 5, saldoVisto: 2 },
      { itemId: 'i3', novoSaldo: 5, saldoVisto: 1 },
    ])
  })

  it('exclusão pega só as peças que o modelo escolheu', async () => {
    const { propostas } = await propor(dados, 'propor_exclusao', { itemIds: ['i2'] })

    expect(propostas[0].payload).toEqual(['i2'])
  })

  it('custo estimado só sai para peça candidata, mesmo que o modelo mande outra', async () => {
    dados.listarPecasSemCusto = vi.fn().mockResolvedValue([
      { itemId: 'i1', marca: 'Maresia', tipo: 'Shorts', tamanho: 'M', preco: 160, saldo: 2 },
      { itemId: 'i2', marca: 'Maresia', tipo: 'Camiseta', tamanho: 'M', preco: 100, saldo: 4 },
    ])

    const { propostas } = await propor(dados, 'propor_custo_estimado', { itemIds: ['i2', 'i3'] })

    expect((propostas[0].payload as { itemId: string }[]).map((p) => p.itemId)).toEqual(['i2'])
  })

  it('fusão conta as peças da marca de origem', async () => {
    const { propostas } = await propor(dados, 'propor_fusao', { alvo: 'marca', origemId: 'm1', destinoId: 'm2' })

    expect(propostas[0].resumo).toMatch(/\(2 peças\)$/)
  })

  it('fusão mostra os nomes do banco, não os que o modelo escreveu', async () => {
    const { propostas } = await propor(dados, 'propor_fusao', {
      alvo: 'tipo', origemId: 't2', destinoId: 't1', origemNome: 'Boné', destinoNome: 'Qualquer',
    })

    expect(propostas[0].itens[0]).toMatchObject({ de: 'Camiseta', para: 'Shorts' })
    expect(propostas[0].resumo).toBe('tipo "Camiseta" vira "Shorts" (1 peça)')
  })

  it('fusão com id que não existe volta como erro para o modelo, sem proposta', async () => {
    const { propostas, resposta } = await propor(dados, 'propor_fusao', {
      alvo: 'marca', origemId: 'm9', destinoId: 'm2',
    })

    expect(propostas).toEqual([])
    expect(resposta.error).toContain('m9')
  })

  it('fusão com alvo desconhecido volta como erro, em vez de virar fusão de marca', async () => {
    const { propostas, resposta } = await propor(dados, 'propor_fusao', {
      alvo: 'cor', origemId: 'm1', destinoId: 'm2',
    })

    expect(propostas).toEqual([])
    expect(resposta.error).toContain('cor')
  })

  // O esquema diz que novoSaldo é obrigatório, mas a API não confere: sem a
  // checagem, a omissão virava proposta de saldo 0 — que tira a peça do cadastro.
  it('falta de argumento obrigatório volta como erro para o modelo, sem proposta', async () => {
    const { propostas, resposta } = await propor(dados, 'propor_ajuste_saldo', { itemIds: ['i1'] })

    expect(propostas).toEqual([])
    expect(resposta.error).toMatch(/falta novoSaldo/)
  })

  it('argumento com tipo fora do esquema volta como erro, em vez de virar NaN na proposta', async () => {
    const { propostas, resposta } = await propor(dados, 'propor_ajuste_saldo', {
      itemIds: ['i1'], novoSaldo: 'cinco',
    })

    expect(propostas).toEqual([])
    expect(resposta.error).toMatch(/novoSaldo deveria ser integer/)
  })

  it('ferramenta de leitura também é conferida, antes de executar', async () => {
    const { resposta } = await propor(dados, 'pesquisar_na_web', {})

    expect(executarLeitura).not.toHaveBeenCalled()
    expect(resposta.error).toMatch(/falta consulta/)
  })
})
