import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  clienteAutenticado,
  criarMarcaETipo,
  registrarItensDaMarca,
  novoRegistro,
  limparRegistro,
  ok,
} from './setup'

/** Chave de acesso de teste: 44 dígitos, como a real. */
const chaveDeTeste = (prefixo: string, sufixo: string) =>
  `${prefixo}${sufixo.replace(/\D/g, '')}`.padEnd(44, '0').slice(0, 44)

describe('importar_nota', () => {
  let supabase: SupabaseClient
  const registro = novoRegistro()

  beforeAll(async () => {
    supabase = await clienteAutenticado()
  })

  afterAll(async () => {
    await limparRegistro(supabase, registro)
  })

  it('cria as linhas de estoque e os movimentos', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)

    const { data: total, error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chaveDeTeste('9', sufixo),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'G', quantidade: 3, preco: 87.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO G' },
        { tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 87.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO M' },
      ],
    })
    await registrarItensDaMarca(supabase, registro, marcaId)

    expect(error).toBeNull()
    expect(total).toBe(2)

    const { data: itens } = await supabase
      .from('itens_estoque').select('tamanho, saldo, custo_medio').eq('marca_id', marcaId)

    expect(itens).toHaveLength(2)
    expect(itens!.find((i) => i.tamanho === 'G')!.saldo).toBe(3)
    expect(Number(itens!.find((i) => i.tamanho === 'G')!.custo_medio)).toBe(39.805)
  })

  it('grava a descrição original da nota no movimento', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chaveDeTeste('2', sufixo),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'G', quantidade: 1, preco: 87.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO G' },
      ],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: itens } = await supabase
      .from('itens_estoque').select('id').eq('marca_id', marcaId)
    const { data: mov } = await supabase
      .from('movimentos_estoque')
      .select('tipo, descricao_origem, nf_chave')
      .eq('item_id', itens![0].id).single()

    // A cor sumiu do estoque, mas continua no rastro: sem isso ninguém
    // reconstrói de qual peça da nota aquela entrada veio.
    expect(mov!.tipo).toBe('entrada_nf')
    expect(mov!.descricao_origem).toBe('CAMISETA SILK LOWKEY PRETO G')
    expect(mov!.nf_chave).toHaveLength(44)
  })

  it('recusa importar a mesma nota duas vezes', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)
    const chave = chaveDeTeste('8', sufixo)
    const linhas = [
      { tipo_id: tipoId, tamanho: 'P', quantidade: 2, preco: 50, custo: 20, origem: 'X' },
    ]

    await ok(supabase.rpc('importar_nota', { p_marca_id: marcaId, p_nf_chave: chave, p_linhas: linhas }))
    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chave, p_linhas: linhas,
    })
    await registrarItensDaMarca(supabase, registro, marcaId)

    expect(error?.message).toContain('nota ja importada')

    const { data: item } = await supabase
      .from('itens_estoque').select('saldo').eq('marca_id', marcaId).single()
    expect(item!.saldo).toBe(2) // e não 4
  })

  it('soma ao saldo de uma linha que já existe', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)
    const linha = { tipo_id: tipoId, tamanho: 'G', quantidade: 2, preco: 87.9, custo: 40, origem: 'X' }

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('7', sufixo), p_linhas: [linha],
    }))
    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('6', sufixo), p_linhas: [linha],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: itens } = await supabase
      .from('itens_estoque').select('saldo').eq('marca_id', marcaId)

    expect(itens).toHaveLength(1)
    expect(itens![0].saldo).toBe(4)
  })

  it('cria uma única linha pendente para tamanhos nulos repetidos', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)
    const linha = { tipo_id: tipoId, tamanho: null, quantidade: 6, preco: 70, custo: 30, origem: 'SORTIDA' }

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('5', sufixo), p_linhas: [linha],
    }))
    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('4', sufixo), p_linhas: [linha],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: itens } = await supabase
      .from('itens_estoque').select('saldo, pendente_tamanho').eq('marca_id', marcaId)

    expect(itens).toHaveLength(1)
    expect(itens![0].saldo).toBe(12)
    expect(itens![0].pendente_tamanho).toBe(true)
  })

  it('não deixa nada gravado quando uma linha é inválida', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)

    const { error } = await supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chaveDeTeste('3', sufixo),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'P', quantidade: 2, preco: 50, custo: 20, origem: 'boa' },
        { tipo_id: tipoId, tamanho: 'M', quantidade: 0, preco: 50, custo: 20, origem: 'ruim' },
      ],
    })
    await registrarItensDaMarca(supabase, registro, marcaId)

    expect(error?.message).toContain('quantidade invalida')

    // A primeira linha era válida e chegou a rodar. Se ela sobreviveu, a
    // transação não voltou atrás — e reimportar a nota dobraria o estoque dela.
    const { count } = await supabase
      .from('itens_estoque').select('*', { count: 'exact', head: true }).eq('marca_id', marcaId)
    expect(count).toBe(0)
  })

  it('grava o modelo na criação da linha', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chaveDeTeste('1', sufixo),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'G', quantidade: 1, preco: 87.9, custo: 39.805, origem: 'CAMISETA SILK LOWKEY PRETO G', modelo: 'SILK LOWKEY' },
      ],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: item } = await supabase
      .from('itens_estoque').select('modelo').eq('marca_id', marcaId).single()

    expect(item!.modelo).toBe('SILK LOWKEY')
  })

  it('preenche o modelo de uma linha existente que ainda não tinha (ex.: criada por entrada manual)', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)

    await ok(supabase.rpc('entrada_manual_item', {
      p_marca_id: marcaId, p_tipo_id: tipoId, p_tamanho: 'M', p_preco: 87.9, p_quantidade: 1,
    }))
    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId,
      p_nf_chave: chaveDeTeste('0', sufixo),
      p_linhas: [
        { tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 87.9, custo: 39.805, origem: 'CAMISETA SUNRISE PRETO M', modelo: 'SUNRISE' },
      ],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: item } = await supabase
      .from('itens_estoque').select('modelo, saldo').eq('marca_id', marcaId).single()

    expect(item!.modelo).toBe('SUNRISE')
    expect(item!.saldo).toBe(2)
  })

  it('não sobrescreve um modelo já definido quando uma nota diferente cai na mesma linha', async () => {
    const { marcaId, tipoId, sufixo } = await criarMarcaETipo(supabase, registro)
    const base = { tipo_id: tipoId, tamanho: 'P', quantidade: 1, preco: 87.9, custo: 39.805 }

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('e', sufixo),
      p_linhas: [{ ...base, origem: 'CAMISETA SURF REPUBLIC PRETO P', modelo: 'SURF REPUBLIC' }],
    }))
    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: chaveDeTeste('f', sufixo),
      p_linhas: [{ ...base, origem: 'CAMISETA SUNRISE PRETO P', modelo: 'SUNRISE' }],
    }))
    await registrarItensDaMarca(supabase, registro, marcaId)

    const { data: item } = await supabase
      .from('itens_estoque').select('modelo, saldo').eq('marca_id', marcaId).single()

    expect(item!.modelo).toBe('SURF REPUBLIC')
    expect(item!.saldo).toBe(2)
  })

  // O vínculo CNPJ → marca entrava por um update à parte, com o erro descartado:
  // a nota importava e a próxima do emitente não reconhecia a marca.
  it('grava o CNPJ livre na marca dentro da importação, sem tomar o de outra marca', async () => {
    const a = await criarMarcaETipo(supabase, registro)
    const b = await criarMarcaETipo(supabase, registro)
    const cnpj = `teste-${crypto.randomUUID()}`
    const linha = (tipoId: string) => [
      { tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 50, custo: 20, origem: 'TESTE CNPJ M' },
    ]

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: a.marcaId, p_nf_chave: null, p_linhas: linha(a.tipoId), p_cnpj_emitente: cnpj,
    }), 'Primeira nota')
    // Mesmo emitente importado noutra marca (ele vende mais de uma): conclui, e o CNPJ fica com a primeira.
    const segunda = await supabase.rpc('importar_nota', {
      p_marca_id: b.marcaId, p_nf_chave: null, p_linhas: linha(b.tipoId), p_cnpj_emitente: cnpj,
    })
    await registrarItensDaMarca(supabase, registro, a.marcaId)
    await registrarItensDaMarca(supabase, registro, b.marcaId)

    expect(segunda.error).toBeNull()
    const marcas = await ok(supabase.from('marcas').select('id, cnpj_emitente').in('id', [a.marcaId, b.marcaId]))
    expect(marcas.find((m) => m.id === a.marcaId)!.cnpj_emitente).toBe(cnpj)
    expect(marcas.find((m) => m.id === b.marcaId)!.cnpj_emitente).toBeNull()
  })

  // O parser do XML devolve '' quando o campo do CNPJ não tem dígito: gravar
  // isso prenderia a marca, e nenhum CNPJ de verdade entraria depois nela.
  it('CNPJ vazio não é gravado na marca', async () => {
    const { marcaId, tipoId } = await criarMarcaETipo(supabase, registro)

    await ok(supabase.rpc('importar_nota', {
      p_marca_id: marcaId, p_nf_chave: null, p_cnpj_emitente: '',
      p_linhas: [{ tipo_id: tipoId, tamanho: 'M', quantidade: 1, preco: 50, custo: 20, origem: 'TESTE CNPJ VAZIO M' }],
    }), 'Nota com CNPJ vazio')
    await registrarItensDaMarca(supabase, registro, marcaId)

    const marca = await ok(supabase.from('marcas').select('cnpj_emitente').eq('id', marcaId).single())
    expect(marca.cnpj_emitente).toBeNull()
  })
})
