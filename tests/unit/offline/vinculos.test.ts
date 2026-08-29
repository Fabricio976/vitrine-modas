import { describe, it, expect } from 'vitest'
import { desfechoDoVinculo } from '@/lib/offline/vinculos'

describe('desfechoDoVinculo', () => {
  it('remove da fila quando o vínculo foi criado', () => {
    expect(desfechoDoVinculo({ status: 'criado' }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('remove da fila quando o vínculo já existia igual', () => {
    expect(desfechoDoVinculo({ status: 'ja_existia' }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('remove sem avisar quando a nota já vinculou o código à MESMA peça', () => {
    // Resultado correto, nada de interessante a dizer.
    expect(desfechoDoVinculo({ status: 'conflito', item_id_atual: 'item-a' }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('avisa quando a nota vinculou o código a OUTRA peça', () => {
    // Alguem bipou a peca errada. O vinculo da nota vence — e a divergencia
    // tem que aparecer, senao some sem ninguem saber que houve engano.
    expect(desfechoDoVinculo({ status: 'conflito', item_id_atual: 'item-b' }, 'item-a'))
      .toEqual({ acao: 'remover', aviso: 'divergente' })
  })

  it('mantém na fila quando não deu para falar com o banco', () => {
    expect(desfechoDoVinculo(null, 'item-a')).toEqual({ acao: 'manter' })
  })
})
