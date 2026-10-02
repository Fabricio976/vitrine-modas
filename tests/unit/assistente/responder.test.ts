import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/assistente/conversa', () => ({ conversarComGemini: vi.fn() }))

import { conversarComGemini } from '@/lib/assistente/conversa'
import { MENSAGEM_DA_FALHA, NenhumModeloRespondeu } from '@/lib/assistente/falhas'
import { responder } from '@/lib/assistente/responder'
import { fonteFalsa } from './fonte-falsa'

// `responder` é o miolo da conversa nos DOIS transportes: a Edge Function do
// Supabase (produção) e o que sobrou no Next. Por isso o tratamento de falha é
// testado aqui, e não na action — ele deixou de pertencer a um lado só.
describe('responder', () => {
  const dados = fonteFalsa()

  beforeEach(() => {
    vi.mocked(conversarComGemini).mockReset()
  })

  it('devolve a resposta quando o modelo responde', async () => {
    vi.mocked(conversarComGemini).mockResolvedValue({ resposta: 'oi!', propostas: [] })

    const r = await responder([], 'oi', dados)

    expect(r.resposta).toBe('oi!')
    expect(r.erro).toBeUndefined()
  })

  it('recusa texto em branco sem gastar cota da API', async () => {
    const r = await responder([], '   ', dados)

    expect(r.erro).toBeTruthy()
    expect(conversarComGemini).not.toHaveBeenCalled()
  })

  // "Tente de novo" aqui seria mentira: o mesmo texto barra de novo.
  it('manda reformular quando o filtro do modelo barra o pedido', async () => {
    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('Pedido barrado pelo filtro do modelo (SAFETY).'),
    )

    const r = await responder([], 'oi', dados)

    expect(r.erro).toMatch(/de outro jeito/i)
    expect(r.erro).not.toMatch(/tente de novo/i)
  })

  // A causa registrada é o que separa "o Gemini falhou" de um erro do próprio
  // `responder`: os dois caem no mesmo catch e na mesma mensagem genérica.
  it('devolve erro legível quando o Gemini falha, sem derrubar a tela', async () => {
    vi.mocked(conversarComGemini).mockRejectedValue(new Error('500 internal'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    const r = await responder([], 'oi', dados)

    expect(r).toEqual({ erro: MENSAGEM_DA_FALHA.desconhecido })
    expect(log).toHaveBeenCalledWith('conversar:', '500 internal')
    log.mockRestore()
  })

  // Os dois que apareceram de verdade nos testes contra a API. A distinção
  // importa: num caso vale tentar de novo em seguida, no outro não adianta.
  it('distingue congestionamento de demora', async () => {
    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand."}}'),
    )
    expect((await responder([], 'oi', dados)).erro).toMatch(/congestionado/i)

    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('The operation was aborted due to timeout'),
    )
    expect((await responder([], 'oi', dados)).erro).toMatch(/demorou/i)
  })

  // O caso que aconteceu de verdade em 2026-09-21: o modelo principal sem cota
  // do dia e o reserva estourando o relógio. A tela dizia só "demorou demais",
  // e quem atende ficaria tentando até a loja fechar.
  it('avisa que a cota do dia acabou mesmo quando o reserva parou por demora', async () => {
    vi.mocked(conversarComGemini).mockRejectedValue(new NenhumModeloRespondeu([
      {
        modelo: 'gemini-3.6-flash',
        causa: '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":'
          + '[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}',
      },
      { modelo: 'gemini-3.5-flash-lite', causa: 'This operation was aborted' },
    ]))

    const r = await responder([], 'oi', dados)

    expect(r.erro).toMatch(/amanhã/i)
    expect(r.erro).not.toMatch(/demorou/i)
  })
})
