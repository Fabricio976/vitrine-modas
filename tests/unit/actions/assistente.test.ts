import { describe, it, expect, vi, beforeEach } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { aplicarProposta } from '@/actions/assistente'
import type { Proposta } from '@/lib/assistente/tipos'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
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

async function aplicarRegistrando(proposta: Proposta, selecionados: string[]) {
  const chamadas: { nome: string; args: Record<string, unknown> }[] = []
  vi.mocked(criarClienteServidor).mockResolvedValue(clienteFalso({
    usuario: { id: 'u1' },
    rpc: async (nome, args) => {
      chamadas.push({ nome, args: args as Record<string, unknown> })
      return { data: 'op-1', error: null }
    },
  }) as never)
  const r = await aplicarProposta(proposta, selecionados, 'pedido')
  return { r, chamadas }
}

const proposta = (acao: Proposta['acao'], payload: unknown[]): Proposta => ({
  acao, resumo: 'resumo', reversivel: true, itens: [], payload, fonteWeb: null,
})

// Nas ações que filtram pela seleção, o caso tem uma peça DESMARCADA: sem ela,
// "filtra pela seleção" e "manda tudo" davam o mesmo resultado.
describe('aplicarProposta — cada ação na sua RPC', () => {
  beforeEach(() => { vi.mocked(criarClienteServidor).mockReset() })

  it('edição manda o valor novo e o visto — o visto é o que o servidor confere', async () => {
    const { chamadas } = await aplicarRegistrando(proposta('editar_cadastro', [
      { itemId: 'i1', marcaId: 'm2', tipoId: 't2', preco: 180, marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 160 },
      { itemId: 'i2', marcaId: 'm2', tipoId: 't2', preco: 180, marcaIdVisto: 'm1', tipoIdVisto: 't1', precoVisto: 150 },
    ]), ['i1'])

    expect(chamadas).toEqual([{
      nome: 'aplicar_edicao_cadastro_assistente',
      args: {
        p_itens: [{
          item_id: 'i1', marca_id: 'm2', tipo_id: 't2', preco: 180,
          marca_id_visto: 'm1', tipo_id_visto: 't1', preco_visto: 160,
        }],
        p_pedido: 'pedido', p_resumo: 'resumo',
      },
    }])
  })

  it('exclusão não leva a peça desmarcada', async () => {
    const { chamadas } = await aplicarRegistrando(proposta('excluir', ['i1', 'i2', 'i3']), ['i1', 'i3'])

    expect(chamadas).toEqual([{
      nome: 'aplicar_exclusao_assistente',
      args: { p_item_ids: ['i1', 'i3'], p_pedido: 'pedido', p_resumo: 'resumo' },
    }])
  })

  it('ajuste de saldo não leva a peça desmarcada', async () => {
    const { chamadas } = await aplicarRegistrando(proposta('ajustar_saldo', [
      { itemId: 'i1', novoSaldo: 5, saldoVisto: 3 },
      { itemId: 'i2', novoSaldo: 0, saldoVisto: 2 },
    ]), ['i2'])

    expect(chamadas).toEqual([{
      nome: 'aplicar_ajuste_saldo_assistente',
      args: {
        p_itens: [{ item_id: 'i2', novo_saldo: 0, saldo_visto: 2 }],
        p_pedido: 'pedido', p_resumo: 'resumo',
      },
    }])
  })

  it('custo estimado não leva a peça desmarcada', async () => {
    const { chamadas } = await aplicarRegistrando(proposta('estimar_custo', [
      { itemId: 'i1', custo: 64.65 },
      { itemId: 'i2', custo: 30 },
    ]), ['i1'])

    expect(chamadas).toEqual([{
      nome: 'aplicar_custo_estimado_assistente',
      args: { p_itens: [{ item_id: 'i1', custo: 64.65 }], p_pedido: 'pedido', p_resumo: 'resumo' },
    }])
  })

  it('entrada cria a peça com os dados da proposta; custo ausente vai como null', async () => {
    const { chamadas } = await aplicarRegistrando(proposta('criar', [
      { marcaId: 'm1', tipoId: 't1', tamanho: 'M', preco: 90, quantidade: 3 },
    ]), [])

    expect(chamadas).toEqual([{
      nome: 'aplicar_entrada_assistente',
      args: {
        p_itens: [{ marca_id: 'm1', tipo_id: 't1', tamanho: 'M', preco: 90, quantidade: 3, custo: null }],
        p_pedido: 'pedido', p_resumo: 'resumo',
      },
    }])
  })

  it('distribuição manda a grade da peça', async () => {
    const grade = [{ tamanho: 'P', quantidade: 2 }, { tamanho: 'G', quantidade: 3 }]
    const { chamadas } = await aplicarRegistrando(
      proposta('distribuir', [{ itemId: 'i1', distribuicao: grade }]), ['i1'],
    )

    expect(chamadas).toEqual([{
      nome: 'aplicar_distribuicao_assistente',
      args: { p_item_id: 'i1', p_distribuicao: grade, p_pedido: 'pedido', p_resumo: 'resumo' },
    }])
  })

  it('fusão manda origem e destino sem trocar', async () => {
    const { chamadas } = await aplicarRegistrando(
      proposta('fundir', [{ alvo: 'marca', origemId: 'm1', destinoId: 'm2' }]), ['m1'],
    )

    expect(chamadas).toEqual([{
      nome: 'aplicar_fusao_assistente',
      args: { p_alvo: 'marca', p_origem: 'm1', p_destino: 'm2', p_pedido: 'pedido', p_resumo: 'resumo' },
    }])
  })
})

describe('aplicarProposta', () => {
  beforeEach(() => { vi.mocked(criarClienteServidor).mockReset() })

  it('manda para a RPC só os itens selecionados', async () => {
    const { r, chamadas } = await aplicarRegistrando(propostaEdicao(), ['i2'])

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

    const { r, chamadas } = await aplicarRegistrando(proposta, ['op-1'])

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
