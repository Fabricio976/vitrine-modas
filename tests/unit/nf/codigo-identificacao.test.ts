import { describe, it, expect } from 'vitest'
import { codigoDeIdentificacao } from '@/lib/nf/codigo-identificacao'

describe('codigoDeIdentificacao', () => {
  it('tira o sufixo de tamanho em letra', () => {
    // Par real da nota da Ondas: mesmo modelo, dois tamanhos, um código só.
    expect(codigoDeIdentificacao('CAM010227702000P', 'P')).toBe('CAM010227702000')
    expect(codigoDeIdentificacao('CAM010227702000G', 'G')).toBe('CAM010227702000')
  })

  it('tira o sufixo de tamanho em número', () => {
    expect(codigoDeIdentificacao('WAL10030385200044', '44')).toBe('WAL100303852000')
  })

  it('tira sufixo de duas letras', () => {
    expect(codigoDeIdentificacao('CAM010222292000GG', 'GG')).toBe('CAM010222292000')
  })

  it('devolve o código inteiro quando ele não termina com o tamanho', () => {
    // Fornecedor cujo cProd não codifica o tamanho: cada tamanho vira seu
    // próprio código e nada agrupa — melhor que agrupar peça errada.
    expect(codigoDeIdentificacao('12345678', 'M')).toBe('12345678')
  })

  it('devolve o código inteiro quando o tamanho é desconhecido', () => {
    expect(codigoDeIdentificacao('CAM010227702000P', null)).toBe('CAM010227702000P')
  })

  it('ignora caixa e espaço em volta', () => {
    expect(codigoDeIdentificacao(' cam010227702000p ', 'P')).toBe('cam010227702000')
  })

  it('devolve null para código ausente ou vazio', () => {
    expect(codigoDeIdentificacao(null, 'P')).toBeNull()
    expect(codigoDeIdentificacao('   ', 'P')).toBeNull()
  })

  it('não devolve string vazia quando o código é só o tamanho', () => {
    expect(codigoDeIdentificacao('GG', 'GG')).toBe('GG')
  })
})
