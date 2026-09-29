import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { agruparLinhas, chaveDaPeca } from '@/lib/nf/agrupar'
import { parsearItensDanfe, type ItemNota } from '@/lib/nf/parser-danfe'
import type { TipoComAliases } from '@/lib/nf/interpretar'

const TIPOS: TipoComAliases[] = [
  { id: 'tipo-camiseta', nome: 'Camiseta', aliases: ['CAMISETA'] },
]

const item = (descricao: string, valorUnitario: number): ItemNota => ({
  descricao, quantidade: 1, valorUnitario, valorTotal: valorUnitario,
  codigoProduto: null, ncm: null, codigoBarras: null, icmsPercentual: 12,
})

describe('agruparLinhas', () => {
  it('junta peças de mesmo tipo, tamanho e preço somando a quantidade', () => {
    // Três camisetas G do mesmo custo: cores diferentes na nota, uma linha de
    // estoque aqui. Esta é a decisão central de todo o sistema.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
      item('CAMISETA SILK LOWKEY BORDO FIGO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(3)
    expect(linhas[0].tamanhos.map((t) => t.tamanho)).toEqual(['G'])
    // A linha carrega o custo da nota; o preço só existe depois que a tela
    // aplica imposto e margem.
    expect(linhas[0].custoUnitario).toBe(39.805)
  })

  it('junta os tamanhos numa linha só, guardando a divisão por dentro', () => {
    // Decisão de 2026-09-12: a nota física traz o código uma vez, então a
    // conferência mostra uma linha por produto. O estoque continua por
    // tamanho, e é `tamanhos` que carrega isso até a gravação.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO M', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(2)
    expect(linhas[0].tamanhos.map((t) => `${t.tamanho}:${t.quantidade}`)).toEqual(['M:1', 'G:1'])
  })

  it('separa por preço quando o custo difere', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK FLAT AZUL NAVY G', 42.655),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
    expect(linhas.map((l) => l.custoUnitario).sort()).toEqual([39.805, 42.655])
  })

  it('separa custos próximos que arredondariam para o mesmo preço', () => {
    // 39,805 e 39,90 dariam o mesmo preço de venda depois de arredondar, mas
    // são remessas de custo real diferente e não podem se fundir, senão o
    // custo de uma delas some da conferência contra o total da nota.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.9),
    ], TIPOS)

    expect(linhas).toHaveLength(2)
    expect(linhas.map((l) => l.custoUnitario).sort()).toEqual([39.805, 39.9])
  })

  it('guarda as descrições originais que formaram a linha', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS)

    expect(linhas[0].tamanhos.flatMap((t) => t.origens)).toEqual([
      'CAMISETA SILK LOWKEY PRETO G',
      'CAMISETA SILK LOWKEY BRANCO G',
    ])
  })

  it('mantém a peça sem tamanho como um tamanho próprio da linha', () => {
    // Sem tamanho reconhecido o item vira peça pendente no estoque, então ele
    // não pode se diluir na contagem de outro tamanho — fica com bucket
    // `null` próprio dentro da linha.
    const linhas = agruparLinhas([
      item('CAMISETA SORTIDA', 39.805),
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].tamanhos.map((t) => t.tamanho)).toEqual([null, 'G'])
  })

  it('respeita a quantidade da nota, não conta linhas', () => {
    const linhas = agruparLinhas([
      { ...item('CAMISETA BASICA P', 20), quantidade: 12 },
    ], TIPOS)

    expect(linhas[0].quantidade).toBe(12)
  })

  it('junta os códigos de barras dos itens que caem na mesma linha', () => {
    // Mesmo cProd nos dois (o código de identificação também entra na chave
    // desde 2026-09-10) — o que este teste verifica é o código de BARRAS
    // acumulando, não o de identificação; cada unidade pode ter uma etiqueta
    // EAN própria mesmo dentro do mesmo modelo.
    const itens = [
      { descricao: 'BOARDSHORT AZUL 42', quantidade: 1, valorUnitario: 87.15,
        valorTotal: 87.15, codigoProduto: 'A42', ncm: null, codigoBarras: '7891111111118',
        icmsPercentual: 12 },
      { descricao: 'BOARDSHORT VERDE 42', quantidade: 2, valorUnitario: 87.15,
        valorTotal: 174.30, codigoProduto: 'A42', ncm: null, codigoBarras: '7892222222225',
        icmsPercentual: 12 },
    ]
    const [linha] = agruparLinhas(itens, [])

    expect(linha.quantidade).toBe(3)
    expect(linha.tamanhos).toHaveLength(1)
    expect(linha.tamanhos[0].codigosBarras).toEqual(['7891111111118', '7892222222225'])
  })

  it('ignora item sem código de barras sem furar a lista', () => {
    const linhas = agruparLinhas([item('CAMISETA P', 10)], [])
    expect(linhas[0].tamanhos[0].codigosBarras).toEqual([])
  })

  it('não deixa o código de barras de um tamanho vazar para outro', () => {
    // O EAN é do tamanho, não do produto: a bermuda 42 e a 46 têm códigos
    // diferentes. Se os dois ficassem na linha inteira, cada peça de estoque
    // herdaria os dois e o leitor abriria a peça errada na venda.
    // Como na nota de verdade: um cProd por tamanho, e é a remoção do sufixo
    // que faz os dois caírem no mesmo código de identificação.
    const bermuda = (descricao: string, codigoProduto: string, codigoBarras: string): ItemNota => ({
      descricao, quantidade: 1, valorUnitario: 87.15, valorTotal: 87.15,
      codigoProduto, ncm: null, codigoBarras, icmsPercentual: 12,
    })

    const linhas = agruparLinhas([
      bermuda('BOARDSHORT ULTRALIGHT 42', 'BER10011796200042', '7893613989328'),
      bermuda('BOARDSHORT ULTRALIGHT 46', 'BER10011796200046', '7893613989342'),
    ], [])

    expect(linhas).toHaveLength(1)
    const [linha] = linhas
    expect(linha.codigosIdentificacao).toEqual(['BER100117962000'])

    expect(linha.tamanhos.map((t) => [t.tamanho, t.codigosBarras])).toEqual([
      ['42', ['7893613989328']],
      ['46', ['7893613989342']],
    ])
  })

  it('extrai o modelo (sem cor) para a linha agrupada', () => {
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS)

    expect(linhas[0].modelo).toBe('SILK LOWKEY')
  })

  it('modelo nulo quando a descrição não deixa nada além do tipo e tamanho', () => {
    const linhas = agruparLinhas([item('CAMISETA PRETO P', 20)], TIPOS)
    expect(linhas[0].modelo).toBeNull()
  })

  it('separa em linhas diferentes peças de código de identificação diferente', () => {
    // Decisão de 2026-09-10, ajustada em 2026-09-12: a conferência agrupa por
    // tipo+preço+código. Três modelos diferentes (três códigos), mesmo
    // tipo/tamanho/custo, viram três linhas
    // — fica mais fácil bater cada linha com a nota física. O agrupamento em
    // /estoque continua por marca+tipo+preço, sem código (ver agrupar-pecas.ts).
    const comCodigo = (descricao: string, codigoProduto: string): ItemNota => ({
      descricao, quantidade: 1, valorUnitario: 57.75, valorTotal: 57.75,
      codigoProduto, ncm: null, codigoBarras: null, icmsPercentual: 12,
    })

    const linhas = agruparLinhas([
      comCodigo('CAMISETA NAVAJO PRETO M', 'CAM010227622000M'),
      comCodigo('CAMISETA NAVAJO CAQUI M', 'CAM010227628000M'),
      comCodigo('CAMISETA GREEN SING OFF WHITE M', 'CAM010227701107M'),
    ], TIPOS)

    expect(linhas).toHaveLength(3)
    expect(linhas.map((l) => l.codigosIdentificacao)).toEqual([
      ['CAM010227622000'], ['CAM010227628000'], ['CAM010227701107'],
    ])
    expect(linhas.every((l) => l.quantidade === 1)).toBe(true)
  })

  it('sem código de identificação, continua juntando por tipo+tamanho+preço como antes', () => {
    // Nota sem cProd (PDF/texto que não expõe o código, ou peça digitada à
    // mão): sem código pra distinguir, o comportamento antigo se preserva.
    const linhas = agruparLinhas([
      item('CAMISETA SILK LOWKEY PRETO G', 39.805),
      item('CAMISETA SILK LOWKEY BRANCO G', 39.805),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(2)
    expect(linhas[0].codigosIdentificacao).toEqual([])
  })

  it('não repete o mesmo código de identificação na linha', () => {
    const comCodigo = (descricao: string): ItemNota => ({
      descricao, quantidade: 1, valorUnitario: 57.75, valorTotal: 57.75,
      codigoProduto: 'CAM010227622000M', ncm: null, codigoBarras: null, icmsPercentual: 12,
    })

    const linhas = agruparLinhas([comCodigo('CAMISETA NAVAJO PRETO M'), comCodigo('CAMISETA NAVAJO PRETO M')], TIPOS)

    expect(linhas[0].codigosIdentificacao).toEqual(['CAM010227622000'])
  })

  it('deixa a lista de códigos vazia quando a nota não traz cProd', () => {
    const linhas = agruparLinhas([item('CAMISETA SILK LOWKEY PRETO G', 39.805)], TIPOS)
    expect(linhas[0].codigosIdentificacao).toEqual([])
  })

  it('junta peças de código igual mesmo com descrições diferentes', () => {
    // Guarda de regressão pro caso oposto: código igual é o que decide juntar,
    // não a descrição. Confirma que a chave nova não regrediu pra "nunca
    // junta" — só passou a exigir código igual, além de tipo+tamanho+preço.
    const comCodigo = (descricao: string, codigoProduto: string): ItemNota => ({
      descricao, quantidade: 1, valorUnitario: 57.75, valorTotal: 57.75,
      codigoProduto, ncm: null, codigoBarras: null, icmsPercentual: 12,
    })

    const linhas = agruparLinhas([
      comCodigo('CAMISETA NAVAJO PRETO M', 'CAM010227622000M'),
      comCodigo('CAMISETA NAVAJO CAQUI M', 'CAM010227622000M'),
    ], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(2)
  })
})

describe('chaveDaPeca', () => {
  it('cada tamanho da mesma linha ganha um carimbo próprio', () => {
    const chaves = ['P', 'M', 'G', null].map((tamanho) => chaveDaPeca('linha-7', tamanho))
    expect(new Set(chaves).size).toBe(4)
  })

  it('o formato é o gravado no banco: mudar faria nota já importada parecer nova', () => {
    expect(chaveDaPeca('linha-7', 'M')).toBe('linha-7|M')
    expect(chaveDaPeca('linha-7', null)).toBe('linha-7|')
  })
})

describe('página real da nota, de ponta a ponta', () => {
  const texto = readFileSync('tests/fixtures/danfe-maresia.txt', 'utf-8')
  const linhas = agruparLinhas(parsearItensDanfe(texto), TIPOS)

  it('transforma as 9 linhas da nota em 3 linhas de conferência', () => {
    // Eram 6 até 2026-09-11, uma por tamanho. Com o tamanho fora da chave
    // sobram os 3 produtos que a nota realmente tem.
    expect(linhas).toHaveLength(3)
  })

  it('preserva a contagem de peças', () => {
    expect(linhas.reduce((t, l) => t + l.quantidade, 0)).toBe(9)
  })

  it('produz exatamente as linhas esperadas, com o custo da nota e a grade', () => {
    const resumo = linhas
      .map((l) => `${l.codigosIdentificacao[0]} ${l.quantidade}x ${l.custoUnitario} ${l.tamanhos.map((t) => `${t.tamanho}:${t.quantidade}`).join(',')}`)
      .sort()

    expect(resumo).toEqual([
      '10003273 4x 39.805 M:1,G:3',
      '10003277 4x 42.655 P:1,M:2,G:1',
      '10123598 1x 48.355 P:1',
    ])
  })

  it('carrega a alíquota de ICMS da nota para a linha', () => {
    const linhas = agruparLinhas([item('CAMISETA SILK G', 39.805)], TIPOS)
    expect(linhas[0].icmsPercentual).toBe(12)
  })

  it('zera a alíquota quando itens da mesma linha discordam', () => {
    // Uma linha vira um custo só no estoque, então não há onde guardar duas
    // antecipações diferentes. Melhor perder a derivação e pedir o percentual
    // do que gravar o custo de um item com o imposto do outro.
    const nacional = { ...item('CAMISETA SILK G', 39.805), icmsPercentual: 12 }
    const importado = { ...item('CAMISETA SILK G', 39.805), icmsPercentual: 4 }

    const linhas = agruparLinhas([nacional, importado], TIPOS)

    expect(linhas).toHaveLength(1)
    expect(linhas[0].quantidade).toBe(2)
    expect(linhas[0].icmsPercentual).toBeNull()
  })
})
