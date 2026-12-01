import { describe, it, expect, vi, beforeEach } from 'vitest'
import { criarClienteServidor } from '@/lib/supabase/server'
import { extrairNota } from '@/lib/nf'
import { analisarNotas, aprenderAlias, importarNota, lerNotaParaSimulacao } from '@/actions/nota'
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
  clienteMock.mockReset()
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

  it('falha ao ler o catálogo de marcas vira erro, não "marca não reconhecida"', async () => {
    clienteMock.mockResolvedValue(porTabela({ marcas: falha }))

    const r = await analisarNotas(umArquivo())

    expect(r.erro).toMatch(/nota.xml: .*catálogo de marcas/)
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

const TIPOS = [{ id: 't1', nome: 'Camisa', aliases: ['CAMISETA'] }]

const ITEM_FRAME = {
  descricao: 'CAMISETA SILK FRAME PRETO P', quantidade: 2, valorUnitario: 39.81, valorTotal: 79.62,
  codigoProduto: '10003296', ncm: null, codigoBarras: null, icmsPercentual: 12,
}

function extracaoCom(itens: unknown[], cabecalho: Record<string, unknown> = {}, viaIa = false) {
  vi.mocked(extrairNota).mockResolvedValue({
    cabecalho: {
      chaveAcesso: '1'.repeat(44), emitente: null, cnpj: '12345678000199',
      marcaSugerida: null, marcaConfiavel: false, valorTotal: null, ...cabecalho,
    },
    itens,
    viaIa,
  } as never)
}

function formDataCom(campo: string, arquivo: File) {
  const fd = new FormData()
  fd.append(campo, arquivo)
  return fd
}

const umXml = () => new File([new Uint8Array([60])], 'nota.xml', { type: 'text/xml' })

describe.each([
  ['analisarNotas', (f: File) => analisarNotas(formDataCom('arquivos', f)), 'nota.xml: ', ' Lance a mercadoria manualmente.'],
  ['lerNotaParaSimulacao', (f: File) => lerNotaParaSimulacao(formDataCom('arquivo', f)), '', ''],
] as const)('%s: o que as duas leituras de nota fazem do mesmo jeito', (_nome, chamar, prefixo, sufixo) => {
  it('recusa o que não é PDF nem XML, citando o arquivo', async () => {
    const r = await chamar(new File([new Uint8Array([60])], 'nota.txt', { type: 'text/plain' }))

    expect(r.erro).toBe('"nota.txt" não é um PDF nem um XML de nota.')
  })

  it('recusa arquivo acima de 10 MB', async () => {
    const grande = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'grande.xml', { type: 'text/xml' })

    expect((await chamar(grande)).erro).toBe('"grande.xml" passa de 10 MB.')
  })

  it('sem sessão a nota nem chega a ser lida, para não gastar a IA de quem não entrou', async () => {
    const semSessao = { getUser: () => Promise.resolve({ data: { user: null }, error: null }) }
    clienteMock.mockResolvedValue(criarClienteMock({ auth: semSessao }) as never)
    extracaoCom([ITEM_FRAME])
    vi.mocked(extrairNota).mockClear()

    const r = await chamar(umXml())

    expect(r.erro).toBe(`${prefixo}Sessão expirada. Entre de novo para ler a nota.`)
    expect(extrairNota).not.toHaveBeenCalled()
  })

  it('arquivo que não dá para ler vira erro, com a orientação só onde ela faz sentido', async () => {
    clienteMock.mockResolvedValue(porTabela({}))
    vi.mocked(extrairNota).mockRejectedValue(new Error('pdf corrompido'))

    expect((await chamar(umXml())).erro).toBe(`${prefixo}Não foi possível ler o arquivo.${sufixo}`)
  })

  it('nota sem itens vira erro, com a orientação só onde ela faz sentido', async () => {
    clienteMock.mockResolvedValue(porTabela({}))
    extracaoCom([])

    expect((await chamar(umXml())).erro).toBe(`${prefixo}Nenhum item encontrado nesta nota.${sufixo}`)
  })
})

describe('lerNotaParaSimulacao', () => {
  it('sem arquivo, pede para anexar', async () => {
    expect(await lerNotaParaSimulacao(new FormData())).toEqual({ erro: 'Anexe o PDF ou o XML da nota.' })
  })

  it('entrega a peça com o custo unitário, a quantidade e o ICMS da nota', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: ok(TIPOS) }))
    extracaoCom([ITEM_FRAME])

    const r = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))

    expect(r.nota?.linhas).toEqual([
      { chave: expect.stringMatching(/.+/), nome: 'Camisa SILK FRAME', quantidade: 2, custo: 39.81, icmsPercentual: 12 },
    ])
  })

  it('tipo fora do catálogo não deixa a peça sem nome', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: ok([]) }))
    extracaoCom([ITEM_FRAME])

    const r = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))

    expect(r.nota?.linhas[0].nome).toBe('Camiseta SILK FRAME')
  })

  it('só consulta o catálogo de tipos, então nota já lançada continua simulável', async () => {
    const from = vi.fn((tabela: string) => criarQueryMock(ok(tabela === 'tipos_peca' ? TIPOS : [])))
    clienteMock.mockResolvedValue(criarClienteMock({ from }) as never)
    extracaoCom([ITEM_FRAME])

    const r = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))

    expect(r.nota?.linhas).toHaveLength(1)
    expect(from.mock.calls.map(([tabela]) => tabela)).toEqual(['tipos_peca'])
  })

  it('catálogo de tipos fora do ar vira erro, não peça de tipo desconhecido', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: falha }))
    extracaoCom([ITEM_FRAME])

    const r = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))

    expect(r).toEqual({ erro: 'Não foi possível consultar o catálogo de tipos de peça. Tente de novo.' })
  })

  it('repassa o aviso de leitura por IA e nomeia o emitente pela marca sugerida, ou pela razão social', async () => {
    clienteMock.mockResolvedValue(porTabela({ tipos_peca: ok(TIPOS) }))

    extracaoCom([ITEM_FRAME], { marcaSugerida: 'Sand Beach', emitente: 'SAND BEACH LTDA' }, true)
    const comMarca = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))
    expect(comMarca.nota).toMatchObject({ viaIa: true, emitente: 'Sand Beach' })

    extracaoCom([ITEM_FRAME], { marcaSugerida: null, emitente: 'SAND BEACH LTDA' })
    const semMarca = await lerNotaParaSimulacao(formDataCom('arquivo', umXml()))
    expect(semMarca.nota).toMatchObject({ viaIa: false, emitente: 'SAND BEACH LTDA' })
  })
})
