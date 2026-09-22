import { describe, it, expect, vi, beforeEach } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { conversarComGemini } from '@/lib/assistente/conversa'
import { NenhumModeloRespondeu } from '@/lib/assistente/falhas'
import { conversar, aplicarProposta } from '@/actions/assistente'
import type { Proposta } from '@/lib/assistente/tipos'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
vi.mock('@/lib/assistente/conversa', () => ({ conversarComGemini: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

type ResultadoRpc = { data: unknown; error: { message: string } | null }

function clienteFalso(opts: {
  usuario?: { id: string } | null
  rpc?: (nome: string, args: unknown) => Promise<ResultadoRpc>
}) {
  return {
    auth: {
      getUser: async () => ({ data: { user: opts.usuario ?? null }, error: null }),
    },
    rpc: opts.rpc ?? (async () => ({ data: 'op-1', error: null })),
  }
}

const propostaEdicao = (): Proposta => ({
  acao: 'editar_cadastro',
  resumo: '2 peças: tipo Boardshorts',
  reversivel: true,
  itens: [
    { itemId: 'i1', descricao: 'A', campo: 'tipo', de: 'Shorts', para: 'Boardshorts', fundeCom: null },
    { itemId: 'i2', descricao: 'B', campo: 'tipo', de: 'Shorts', para: 'Boardshorts', fundeCom: null },
  ],
  payload: [
    { itemId: 'i1', marcaId: 'm1', tipoId: 't2', preco: 160, marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 160 },
    { itemId: 'i2', marcaId: 'm1', tipoId: 't2', preco: 160, marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 160 },
  ],
  fonteWeb: null,
})

describe('conversar', () => {
  beforeEach(() => {
    vi.mocked(criarClienteServidor).mockReset()
    vi.mocked(conversarComGemini).mockReset()
  })

  // Sem esta checagem, um estranho sem credenciais não escreve no banco (a RLS
  // barra), mas torra a cota da API do Gemini.
  it('não chama o Gemini quando não há sessão', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: null }) as never,
    )

    const r = await conversar([], 'oi')

    expect(r.erro).toBeTruthy()
    expect(conversarComGemini).not.toHaveBeenCalled()
  })

  it('conversa quando há sessão', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )
    vi.mocked(conversarComGemini).mockResolvedValue({ resposta: 'oi!', propostas: [] })

    const r = await conversar([], 'oi')

    expect(r.resposta).toBe('oi!')
    expect(r.erro).toBeUndefined()
  })

  // "Tente de novo" aqui seria mentira: o mesmo texto barra de novo.
  it('manda reformular quando o filtro do modelo barra o pedido', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )
    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('Pedido barrado pelo filtro do modelo (SAFETY).'),
    )

    const r = await conversar([], 'oi')

    expect(r.erro).toMatch(/de outro jeito/i)
    expect(r.erro).not.toMatch(/tente de novo/i)
  })

  it('devolve erro legível quando o Gemini falha, sem derrubar a tela', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )
    vi.mocked(conversarComGemini).mockRejectedValue(new Error('500 internal'))

    const r = await conversar([], 'oi')

    expect(r.erro).toBeTruthy()
    expect(r.resposta).toBeUndefined()
  })

  // Os dois que apareceram de verdade nos testes contra a API. A distinção
  // importa: num caso vale tentar de novo em seguida, no outro não adianta.
  it('distingue congestionamento de demora', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )

    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand."}}'),
    )
    expect((await conversar([], 'oi')).erro).toMatch(/congestionado/i)

    vi.mocked(conversarComGemini).mockRejectedValue(
      new Error('The operation was aborted due to timeout'),
    )
    expect((await conversar([], 'oi')).erro).toMatch(/demorou/i)
  })

  // O caso que aconteceu de verdade em 2026-09-21: o modelo principal sem cota
  // do dia e o reserva estourando o relógio. A tela dizia só "demorou demais",
  // e quem atende ficaria tentando até a loja fechar.
  it('avisa que a cota do dia acabou mesmo quando o reserva parou por demora', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )
    vi.mocked(conversarComGemini).mockRejectedValue(new NenhumModeloRespondeu([
      {
        modelo: 'gemini-3.6-flash',
        causa: '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":'
          + '[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}',
      },
      { modelo: 'gemini-3.5-flash-lite', causa: 'This operation was aborted' },
    ]))

    const r = await conversar([], 'oi')

    expect(r.erro).toMatch(/amanhã/i)
    expect(r.erro).not.toMatch(/demorou/i)
  })
})

describe('aplicarProposta', () => {
  beforeEach(() => { vi.mocked(criarClienteServidor).mockReset() })

  it('manda para a RPC só os itens selecionados', async () => {
    const chamadas: { nome: string; args: Record<string, unknown> }[] = []
    vi.mocked(criarClienteServidor).mockResolvedValue(clienteFalso({
      usuario: { id: 'u1' },
      rpc: async (nome, args) => {
        chamadas.push({ nome, args: args as Record<string, unknown> })
        return { data: 'op-1', error: null }
      },
    }) as never)

    const r = await aplicarProposta(propostaEdicao(), ['i2'], 'muda pra boardshorts')

    expect(r.erro).toBeUndefined()
    expect(chamadas[0].nome).toBe('aplicar_edicao_cadastro_assistente')
    const itens = chamadas[0].args.p_itens as { item_id: string }[]
    expect(itens).toHaveLength(1)
    expect(itens[0].item_id).toBe('i2')
  })

  it('recusa acima do teto de 50 sem tocar na RPC', async () => {
    let chamou = false
    vi.mocked(criarClienteServidor).mockResolvedValue(clienteFalso({
      usuario: { id: 'u1' },
      rpc: async () => { chamou = true; return { data: null, error: null } },
    }) as never)

    const proposta = propostaEdicao()
    proposta.payload = Array.from({ length: 51 }, (_, i) => ({
      itemId: `i${i}`, marcaId: 'm1', tipoId: 't2', preco: 160,
      marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 160,
    }))
    const ids = proposta.payload.map((p) => (p as { itemId: string }).itemId)

    const r = await aplicarProposta(proposta, ids, 'x')

    expect(r.erro).toContain('50')
    expect(chamou).toBe(false)
  })

  it('recusa quando nada está selecionado', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: { id: 'u1' } }) as never,
    )

    const r = await aplicarProposta(propostaEdicao(), [], 'x')

    expect(r.erro).toBeTruthy()
  })

  it('traduz o conflito de concorrência para uma frase que a loja entende', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(clienteFalso({
      usuario: { id: 'u1' },
      rpc: async () => ({
        data: null,
        error: { message: 'a peca 123 mudou desde a proposta' },
      }),
    }) as never)

    const r = await aplicarProposta(propostaEdicao(), ['i1'], 'x')

    expect(r.erro).toMatch(/mudou|refaça|de novo/i)
    expect(r.operacaoId).toBeUndefined()
  })

  // A proposta de desfazer tem ação própria. Antes ela viajava disfarçada de
  // 'editar_cadastro' e era identificada pelo formato do payload — quem
  // mexesse naquele case quebrava o desfazer sem perceber.
  it('encaminha a proposta de desfazer para a RPC de desfazer', async () => {
    const chamadas: { nome: string; args: Record<string, unknown> }[] = []
    vi.mocked(criarClienteServidor).mockResolvedValue(clienteFalso({
      usuario: { id: 'u1' },
      rpc: async (nome, args) => {
        chamadas.push({ nome, args: args as Record<string, unknown> })
        return { data: 'op-nova', error: null }
      },
    }) as never)

    const proposta: Proposta = {
      acao: 'desfazer',
      resumo: 'desfazer: 3 peças',
      reversivel: false,
      itens: [{
        itemId: 'op-1', descricao: '3 peças', campo: 'operação',
        de: 'aplicada', para: 'desfeita', fundeCom: null,
      }],
      payload: [{ desfazerOperacaoId: 'op-1' }],
      fonteWeb: null,
    }

    const r = await aplicarProposta(proposta, ['op-1'], 'desfaz')

    expect(r.erro).toBeUndefined()
    expect(chamadas[0].nome).toBe('desfazer_operacao_assistente')
    expect(chamadas[0].args.p_operacao_id).toBe('op-1')
  })

  it('não aplica sem sessão', async () => {
    vi.mocked(criarClienteServidor).mockResolvedValue(
      clienteFalso({ usuario: null }) as never,
    )

    const r = await aplicarProposta(propostaEdicao(), ['i1'], 'x')

    expect(r.erro).toBeTruthy()
  })
})
