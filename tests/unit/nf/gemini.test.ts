import { describe, it, expect, vi, beforeEach } from 'vitest'

const generateContent = vi.fn()
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent } },
  FinishReason: { STOP: 'STOP' },
}))

const pdf = new Uint8Array([37, 80, 68, 70])
const leu = (bruto: unknown) => ({ text: JSON.stringify(bruto), candidates: [{ finishReason: 'STOP' }] })
const item = { descricao: 'CAMISETA SILK LOWKEY P', quantidade: 2, valorUnitario: 39.9, valorTotal: 79.8 }

describe('extrairComGemini', () => {
  beforeEach(() => {
    generateContent.mockReset()
    process.env.GEMINI_API_KEY = 'chave-de-teste'
  })

  it('mapeia os itens quando a leitura vem completa', async () => {
    generateContent.mockResolvedValue(leu({ itens: [item] }))

    const { extrairComGemini } = await import('@/lib/nf/gemini')
    const r = await extrairComGemini(pdf)

    expect(r.itens).toEqual([{ ...item, codigoProduto: null, ncm: null, codigoBarras: null, icmsPercentual: null }])
  })

  // Sem texto, o `?? '{}'` virava nota de zero itens — e a tela dizia "nenhum
  // item encontrado" no lugar do motivo real.
  it('estoura com o motivo quando o modelo não devolve texto', async () => {
    generateContent.mockResolvedValue({ text: undefined, candidates: [{ finishReason: 'MAX_TOKENS' }] })

    const { extrairComGemini } = await import('@/lib/nf/gemini')
    await expect(extrairComGemini(pdf)).rejects.toThrow(/MAX_TOKENS/)
  })

  it('estoura quando um item vem sem valor unitário, em vez de custo zero', async () => {
    generateContent.mockResolvedValue(leu({ itens: [{ ...item, valorUnitario: undefined }] }))

    const { extrairComGemini } = await import('@/lib/nf/gemini')
    await expect(extrairComGemini(pdf)).rejects.toThrow(/Item 1.*valor unitário/)
  })

  it('estoura quando um item vem sem descrição, em vez de entrar em branco', async () => {
    generateContent.mockResolvedValue(leu({ itens: [item, { ...item, descricao: '  ' }] }))

    const { extrairComGemini } = await import('@/lib/nf/gemini')
    await expect(extrairComGemini(pdf)).rejects.toThrow(/Item 2.*descrição/)
  })

  it('estoura quando um item vem com quantidade zero, em vez de sumir da nota', async () => {
    generateContent.mockResolvedValue(leu({ itens: [{ ...item, quantidade: 0 }] }))

    const { extrairComGemini } = await import('@/lib/nf/gemini')
    await expect(extrairComGemini(pdf)).rejects.toThrow(/Item 1.*quantidade/)
  })
})
