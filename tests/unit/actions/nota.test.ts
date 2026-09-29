import { describe, it, expect, vi, beforeEach } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { extrairNota } from '@/lib/nf'
import { analisarNotas, aprenderAlias, importarNota } from '@/actions/nota'
import { criarQueryMock, criarClienteMock, type ResultadoSupabase } from './_supabase-mock'

vi.mock('@/lib/supabase/server', () => ({ criarClienteServidor: vi.fn() }))
vi.mock('@/lib/nf', () => ({ extrairNota: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const clienteMock = vi.mocked(criarClienteServidor)

const ok = (data: unknown): ResultadoSupabase => ({ data, error: null })
const falha: ResultadoSupabase = { data: null, error: { message: 'connection refused' } }
const porTabela = (resultados: Record<string, ResultadoSupabase>) =>
  criarClienteMock({ from: (tabela) => criarQueryMock(resultados[tabela] ?? ok([])) }) as never

function umArquivo() {
  const fd = new FormData()
  fd.append('arquivos', new File([new Uint8Array([60])], 'nota.xml', { type: 'text/xml' }))
  return fd
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(extrairNota).mockResolvedValue({
    cabecalho: {
      chaveAcesso: '1'.repeat(44), emitente: null, cnpj: '12345678000199',
      marcaSugerida: null, marcaConfiavel: false, valorTotal: null,
    },
    itens: [{
      descricao: 'CAMISETA P', quantidade: 1, valorUnitario: 10, valorTotal: 10,
      codigoProduto: null, ncm: null, codigoBarras: null, icmsPercentual: null,
    }],
    viaIa: false,
  })
})

describe('analisarNotas', () => {
  // Com o erro descartado, banco fora do ar virava "marca não reconhecida" e a
  // conferência seguia com um catálogo vazio, com cara de normal.
  it('falha ao ler o catálogo vira erro, não "marca não reconhecida"', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: falha }))

    const r = await analisarNotas(umArquivo())

    expect(r.erro).toMatch(/nota\.xml: .*catálogo/)
    expect(r.analises).toBeUndefined()
  })

  it('falha ao conferir importação anterior vira erro, não "nota nova"', async () => {
    clienteMock.mockResolvedValue(porTabela({ movimentos_estoque: falha }))

    const r = await analisarNotas(umArquivo())

    expect(r.erro).toMatch(/já foi importada/)
    expect(r.analises).toBeUndefined()
  })
})

describe('aprenderAlias', () => {
  it('falha do banco ao ler o tipo não vira "tipo não encontrado"', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: falha }))

    expect(await aprenderAlias('t1', 'cropped')).toEqual({ erro: 'Não foi possível salvar o apelido.' })
  })

  it('tipo que não existe continua dizendo que não achou', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: ok(null) }))

    expect(await aprenderAlias('t1', 'cropped')).toEqual({ erro: 'Tipo de peça não encontrado.' })
  })
})

describe('importarNota', () => {
  // O vínculo CNPJ → marca é da RPC, na mesma transação da nota. Um update à
  // parte, com o erro descartado, deixava a nota importada sem o vínculo.
  it('manda o CNPJ para a RPC, sem update separado na marca', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 1, error: null })
    const from = vi.fn()
    clienteMock.mockResolvedValue(criarClienteMock({ rpc, from }) as never)
    const linha = {
      tipoId: 't1', tamanho: 'M', quantidade: 1, preco: 50, custo: 20, origem: 'X',
      modelo: null, codigosBarras: [], codigosIdentificacao: [], chave: 'k1',
    }

    expect(await importarNota('m1', [linha], 'chave', '12345678000199')).toEqual({ total: 1 })
    expect(rpc).toHaveBeenCalledWith('importar_nota', expect.objectContaining({ p_cnpj_emitente: '12345678000199' }))
    expect(from).not.toHaveBeenCalled()
  })
})
