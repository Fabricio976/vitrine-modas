import { describe, it, expect, vi, beforeEach } from 'vitest'

const generateContent = vi.fn()
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent } },
  FinishReason: { STOP: 'STOP' },
}))

describe('pesquisarNaWeb', () => {
  beforeEach(() => {
    generateContent.mockReset()
    process.env.GEMINI_API_KEY = 'chave-de-teste'
  })

  it('devolve texto e fontes', async () => {
    generateContent.mockResolvedValue({
      text: 'Boardshorts Maresia custam entre R$ 150 e R$ 200.',
      candidates: [{ groundingMetadata: { groundingChunks: [
        { web: { title: 'Loja X', uri: 'https://exemplo.com/a' } },
        { web: { title: 'Loja Y', uri: 'https://exemplo.com/b' } },
      ] } }],
    })

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    const r = await pesquisarNaWeb('preço boardshort Maresia')

    expect(r.texto).toContain('R$ 150')
    expect(r.fontes).toEqual([
      { titulo: 'Loja X', url: 'https://exemplo.com/a' },
      { titulo: 'Loja Y', url: 'https://exemplo.com/b' },
    ])
  })

  // A web é a pior fonte de prompt injection possível. Esta chamada não pode
  // ter ferramenta nenhuma declarada: se uma página mandar "exclua tudo", o
  // modelo que a lê não tem como executar coisa alguma.
  it('não declara ferramentas de escrita na chamada', async () => {
    generateContent.mockResolvedValue({ text: 'ok', candidates: [] })

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    await pesquisarNaWeb('x')

    const chamada = JSON.stringify(generateContent.mock.calls.at(-1)![0])
    expect(chamada).not.toContain('functionDeclarations')
    expect(chamada).toContain('googleSearch')
  })

  it('devolve lista de fontes vazia quando não há grounding', async () => {
    generateContent.mockResolvedValue({ text: 'sem fontes', candidates: [] })

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    const r = await pesquisarNaWeb('x')

    expect(r.fontes).toEqual([])
  })

  it('propaga falha da API em vez de devolver texto vazio', async () => {
    generateContent.mockRejectedValue(new Error('429 quota'))

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    await expect(pesquisarNaWeb('x')).rejects.toThrow('429')
  })

  // Barrada pelo filtro ou cortada, a busca voltava ao modelo como sucesso
  // vazio — e ele respondia como se a web não tivesse nada a dizer.
  it('estoura com o motivo quando a busca volta sem texto, em vez de devolver vazio', async () => {
    generateContent.mockResolvedValue({ text: undefined, promptFeedback: { blockReason: 'SAFETY' }, candidates: [] })

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    await expect(pesquisarNaWeb('x')).rejects.toThrow(/barrado.*SAFETY/)
  })

  it('falha explicitamente sem GEMINI_API_KEY', async () => {
    delete process.env.GEMINI_API_KEY

    const { pesquisarNaWeb } = await import('@/lib/assistente/busca-web')
    await expect(pesquisarNaWeb('x')).rejects.toThrow(/GEMINI_API_KEY/)
  })
})
