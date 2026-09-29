import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/offline/deposito', () => ({
  lerFila: vi.fn(), removerDaFila: vi.fn(), atualizarNaFila: vi.fn(),
}))
vi.mock('@/lib/supabase/client', () => ({ criarClienteBrowser: vi.fn() }))
vi.mock('@/lib/cache/invalidar', () => ({ invalidarVendas: vi.fn(), invalidarFiado: vi.fn() }))

import { lerFila, removerDaFila, atualizarNaFila } from '@/lib/offline/deposito'
import { criarClienteBrowser } from '@/lib/supabase/client'
import { invalidarVendas, invalidarFiado } from '@/lib/cache/invalidar'
import { sincronizarFila } from '@/lib/offline/sincronizar'
import type { VendaNaFila } from '@/lib/offline/fila'
import { venda } from './_fixtures'

type ErroDoBanco = { code?: string; message: string }

function filaCom(...vendas: VendaNaFila[]) {
  vi.mocked(lerFila).mockResolvedValue(vendas)
}

// Venda não declarada lança: responder sucesso a qualquer id deixava o teste
// passar mesmo que a fila enviasse a venda errada.
function bancoResponde(porVenda: Record<string, ErroDoBanco | null>) {
  const rpc = vi.fn(async (_fn: string, args: { p_venda_id: string }) => {
    if (!(args.p_venda_id in porVenda)) throw new Error(`venda ${args.p_venda_id} não declarada no teste`)
    return { data: null, error: porVenda[args.p_venda_id] }
  })
  vi.mocked(criarClienteBrowser).mockReturnValue({ rpc } as never)
  return rpc
}

const enviadas = (rpc: ReturnType<typeof bancoResponde>) => rpc.mock.calls.map(([, args]) => args.p_venda_id)

const a = venda({ id: 'a', criadoEm: '2026-08-17T10:00:00.000Z' })
const b = venda({ id: 'b', criadoEm: '2026-08-17T11:00:00.000Z' })
const c = venda({ id: 'c', criadoEm: '2026-08-17T12:00:00.000Z' })

describe('sincronizarFila', () => {
  beforeEach(() => { vi.clearAllMocks() })

  // A integração chama a RPC direto: só aqui se prova que a fila manda a hora
  // em que a peça saiu (não a do envio), a origem offline e o dono do fiado.
  it('manda a venda com a hora e a origem do celular, e o cliente do fiado', async () => {
    filaCom(venda({
      id: 'a',
      criadoEm: '2026-08-17T01:30:00.000Z',
      itens: [{ itemId: 'i1', quantidade: 2, precoUnitario: 100, descontoUnitario: 10 }],
      pagamentos: [{ forma: 'avista', valor: 80 }, { forma: 'fiado', valor: 100, clienteId: 'cl1' }],
    }))
    const rpc = bancoResponde({ a: null })

    await sincronizarFila()

    expect(rpc).toHaveBeenCalledWith('registrar_venda', {
      p_itens: [{ item_id: 'i1', quantidade: 2, preco_unitario: 100, desconto_unitario: 10 }],
      p_pagamentos: [
        { forma: 'avista', valor: 80, cliente_id: null },
        { forma: 'fiado', valor: 100, cliente_id: 'cl1' },
      ],
      p_venda_id: 'a',
      p_criado_em: '2026-08-17T01:30:00.000Z',
      p_origem: 'offline',
    })
  })

  it('venda aceita sai da fila; com fiado, o cache do fiado é invalidado', async () => {
    filaCom(venda({ id: 'a', pagamentos: [{ forma: 'fiado', valor: 100, clienteId: 'cl1' }] }))
    bancoResponde({ a: null })

    expect(await sincronizarFila()).toBe(0)
    expect(removerDaFila).toHaveBeenCalledWith('a')
    expect(invalidarVendas).toHaveBeenCalled()
    expect(invalidarFiado).toHaveBeenCalled()
  })

  // A primeira tentativa chegou e a resposta se perdeu: a venda está gravada.
  it('venda que já estava gravada sai da fila, sem virar conflito', async () => {
    filaCom(a)
    bancoResponde({ a: { code: '23505', message: 'duplicate key value violates unique constraint "vendas_pkey"' } })

    expect(await sincronizarFila()).toBe(0)
    expect(removerDaFila).toHaveBeenCalledWith('a')
    expect(atualizarNaFila).not.toHaveBeenCalled()
  })

  it('conflito não apaga: soma a tentativa, guarda o motivo e segue para a próxima', async () => {
    filaCom(b, a)
    const rpc = bancoResponde({ a: { code: 'P0001', message: 'estoque insuficiente para o item i1' }, b: null })

    expect(await sincronizarFila()).toBe(1)
    expect(enviadas(rpc)).toEqual(['a', 'b'])
    expect(atualizarNaFila).toHaveBeenCalledWith({ ...a, tentativas: 1, ultimoErro: 'conflito' })
    expect(removerDaFila).toHaveBeenCalledTimes(1)
    expect(removerDaFila).toHaveBeenCalledWith('b')
  })

  it('sem conexão, para na mais antiga e conta todas as que ficaram esperando', async () => {
    filaCom(c, a, b)
    const rpc = bancoResponde({ a: { message: 'Failed to fetch' }, b: null, c: null })

    // É esse número que a tela mostra em "N vendas esperam para subir".
    expect(await sincronizarFila()).toBe(3)
    expect(enviadas(rpc)).toEqual(['a'])
    expect(atualizarNaFila).toHaveBeenCalledWith({ ...a, tentativas: 1, ultimoErro: 'sem conexão' })
    expect(removerDaFila).not.toHaveBeenCalled()
  })

  it('venda que esgotou as tentativas continua na fila e não é reenviada', async () => {
    filaCom(venda({ id: 'a', tentativas: 10 }))
    const rpc = bancoResponde({})

    expect(await sincronizarFila()).toBe(1)
    expect(rpc).not.toHaveBeenCalled()
    expect(removerDaFila).not.toHaveBeenCalled()
  })
})
