import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado, criarItemComSaldo, criarClienteDeTeste,
  novoRegistro, limparRegistro, ok, type RegistroDeTeste,
} from './setup'

let supabase: SupabaseClient
let registro: RegistroDeTeste

beforeAll(async () => {
  supabase = await clienteAutenticado()
  registro = novoRegistro()
})

afterAll(async () => {
  await limparRegistro(supabase, registro)
})

const itemComSaldo = (preco: number, saldo: number) =>
  criarItemComSaldo(supabase, registro, preco, saldo)

describe('registrar_venda com rateio', () => {
  it('aceita venda paga so em dinheiro', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 100 }],
    })
    expect(error).toBeNull()
    expect(data).toBeTruthy()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('forma, valor').eq('venda_id', data)
    expect(pags).toHaveLength(1)
    expect(Number(pags![0].valor)).toBe(100)
  })

  it('aceita a forma avista, que substituiu pix e dinheiro na tela', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { data, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'avista', valor: 100 }],
    })
    expect(error).toBeNull()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('forma, valor').eq('venda_id', data)
    expect(pags).toHaveLength(1)
    expect(pags![0].forma).toBe('avista')
  })

  it('aceita dinheiro mais fiado e guarda o dono da divida', async () => {
    const itemId = await itemComSaldo(189.9, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const { data: vendaId, error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 189.9, desconto_unitario: 0 }],
      p_pagamentos: [
        { forma: 'dinheiro', valor: 100 },
        { forma: 'fiado', valor: 89.9, cliente_id: clienteId },
      ],
    })
    expect(error).toBeNull()

    const { data: pags } = await supabase
      .from('venda_pagamentos').select('forma, valor, cliente_id').eq('venda_id', vendaId)
    expect(pags).toHaveLength(2)
    const oFiado = pags!.find((p) => p.forma === 'fiado')!
    expect(Number(oFiado.valor)).toBe(89.9)
    expect(oFiado.cliente_id).toBe(clienteId)
  })

  it('recusa quando a soma dos pagamentos nao fecha o total', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 90 }],
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('nao fecha')
  })

  it('recusa fiado sem cliente', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100 }],
    })
    expect(error?.message).toContain('fiado sem cliente')
  })

  it('nao deixa rastro quando o rateio e invalido — a venda inteira volta atras', async () => {
    const itemId = await itemComSaldo(100, 3)
    const { error } = await supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'dinheiro', valor: 90 }],
    })
    expect(error?.message).toContain('pagamento nao fecha')
    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('id', itemId).single()
    expect(item!.saldo).toBe(3) // nada foi baixado
  })
})

describe('receber_pagamento_fiado', () => {
  async function clienteDevendo(valor: number) {
    const itemId = await itemComSaldo(valor, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: valor, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor, cliente_id: clienteId }],
    }))
    return clienteId
  }

  it('abate a divida sem virar receita', async () => {
    const clienteId = await clienteDevendo(100)
    const outroClienteId = await clienteDevendo(100)
    await ok(supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: outroClienteId, p_valor: 10, p_forma: 'dinheiro', p_observacao: null,
    }))

    // O pagamento nao cria venda nova: a receita ja foi contada quando a peca
    // saiu. A contagem e global, em volta da chamada: so o fiado guarda o
    // cliente em venda_pagamentos (`fiado_tem_dono`), entao uma venda nova paga
    // em dinheiro ficaria fora de um filtro por cliente. A suite de integracao
    // roda em serie, e nada mais escreve entre as duas leituras.
    const pagamentosDeVenda = async () => {
      const { count, error } = await supabase
        .from('venda_pagamentos').select('*', { count: 'exact', head: true })
      if (error) throw new Error(`Falha ao contar venda_pagamentos: ${error.message}`)
      return count!
    }
    const antes = await pagamentosDeVenda()

    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 40, p_forma: 'dinheiro', p_observacao: null,
    })
    expect(error).toBeNull()
    expect(await pagamentosDeVenda() - antes).toBe(0)

    // Cada abatimento fica com o proprio dono; o do outro cliente esta na
    // tabela para o filtro por cliente fazer diferenca.
    const abatimentosDe = async (id: string) => (await supabase
      .from('pagamentos_fiado').select('*', { count: 'exact', head: true })
      .eq('cliente_id', id)).count
    expect(await abatimentosDe(clienteId)).toBe(1)
    expect(await abatimentosDe(outroClienteId)).toBe(1)
  })

  it('abate a divida em avista', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 40, p_forma: 'avista', p_observacao: null,
    })
    expect(error).toBeNull()

    const { data: pagos } = await supabase
      .from('pagamentos_fiado').select('forma, valor').eq('cliente_id', clienteId)
    expect(pagos).toHaveLength(1)
    expect(pagos![0].forma).toBe('avista')
  })

  it('recusa pagamento maior que a divida', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 150, p_forma: 'pix', p_observacao: null,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('maior que a divida')
  })

  it('recusa valor zero', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 0, p_forma: 'pix', p_observacao: null,
    })
    expect(error?.message).toContain('valor invalido')
  })

  it('recusa pagar fiado com fiado', async () => {
    const clienteId = await clienteDevendo(100)
    const { error } = await supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 10, p_forma: 'fiado', p_observacao: null,
    })
    expect(error?.message).toContain('forma invalida para abater fiado')
  })
})

describe('vw_saldo_cliente', () => {
  it('mostra saldo zero para cliente que nunca levou fiado', async () => {
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    const { data } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(data!.saldo)).toBe(0)
  })

  it('soma o fiado e abate os pagamentos', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    }))
    await ok(supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 40, p_forma: 'dinheiro', p_observacao: null,
    }))

    const { data } = await supabase
      .from('vw_saldo_cliente').select('devido, pago, saldo').eq('id', clienteId).single()
    expect(Number(data!.devido)).toBe(100)
    expect(Number(data!.pago)).toBe(40)
    expect(Number(data!.saldo)).toBe(60)
  })

  it('fiado aparece na view de pagamentos como qualquer outra forma', async () => {
    const itemId = await itemComSaldo(150, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    // A view soma o mes inteiro, e as vendas de outros testes ja bastariam para
    // as formas aparecerem nela: so a diferenca em volta desta venda prova o
    // efeito dela. Em centavos, para a soma de reais nao deixar residuo de
    // ponto flutuante na diferenca.
    const totais = async () => {
      const linhas = await ok(supabase
        .from('vw_pagamentos_mes').select('origem, forma, no_caixa, total'))
      const porLinha = new Map<string, number>()
      for (const l of linhas) {
        const chave = `${l.origem} ${l.forma} no_caixa=${l.no_caixa}`
        porLinha.set(chave, (porLinha.get(chave) ?? 0) + Math.round(Number(l.total) * 100))
      }
      return porLinha
    }
    const antes = await totais()

    await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 150, desconto_unitario: 0 }],
      p_pagamentos: [
        { forma: 'dinheiro', valor: 50 },
        { forma: 'fiado', valor: 100, cliente_id: clienteId },
      ],
    }))

    const depois = await totais()
    const mudou = Object.fromEntries([...new Set([...antes.keys(), ...depois.keys()])]
      .map((chave) => [chave, (depois.get(chave) ?? 0) - (antes.get(chave) ?? 0)] as const)
      .filter(([, diferenca]) => diferenca !== 0))
    // Fiado nao some do relatorio: ele e uma forma de pagamento e aparece. O
    // que o separa das outras e a coluna no_caixa, nao a ausencia.
    expect(mudou).toEqual({
      'venda fiado no_caixa=false': 10000,
      'venda dinheiro no_caixa=true': 5000,
    })
  })

  it('abate de fiado entra no caixa, marcado como abate e nao como venda', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)
    await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    }))

    // Delta em volta do abate: a view soma o mês inteiro, e linhas de outros
    // testes bastavam para um "tem pelo menos uma" sem este abate ter entrado.
    const abates = () => ok(supabase
      .from('vw_pagamentos_mes').select('no_caixa, total').eq('origem', 'abate_fiado'))
    const soma = (linhas: { total: number }[]) => linhas.reduce((t, l) => t + Number(l.total), 0)
    const antes = soma(await abates())

    await ok(supabase.rpc('receber_pagamento_fiado', {
      p_cliente_id: clienteId, p_valor: 30, p_forma: 'dinheiro', p_observacao: null,
    }))

    const depois = await abates()
    expect(soma(depois) - antes).toBeCloseTo(30, 2)
    expect(depois.every((r) => r.no_caixa === true)).toBe(true)
  })

  it('venda estornada cancela a divida que ela criou', async () => {
    const itemId = await itemComSaldo(100, 5)
    const { clienteId } = await criarClienteDeTeste(supabase, registro)

    const vendaId = await ok(supabase.rpc('registrar_venda', {
      p_itens: [{ item_id: itemId, quantidade: 1, preco_unitario: 100, desconto_unitario: 0 }],
      p_pagamentos: [{ forma: 'fiado', valor: 100, cliente_id: clienteId }],
    }))
    const { data: devendo } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(devendo!.saldo)).toBe(100)

    await ok(supabase.rpc('estornar_venda', { p_venda_id: vendaId }))

    const { data } = await supabase
      .from('vw_saldo_cliente').select('saldo').eq('id', clienteId).single()
    expect(Number(data!.saldo)).toBe(0)
  })
})
