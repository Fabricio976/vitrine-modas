import { describe, it, expect } from 'vitest'
import { desfechoDoVinculo } from '@/lib/offline/vinculos'

describe('desfechoDoVinculo', () => {
  it('remove da fila quando o vínculo foi criado', () => {
    expect(desfechoDoVinculo({ data: { status: 'criado' }, error: null }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('remove da fila quando o vínculo já existia igual', () => {
    expect(desfechoDoVinculo({ data: { status: 'ja_existia' }, error: null }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('remove sem avisar quando a nota já vinculou o código à MESMA peça', () => {
    // Resultado correto, nada de interessante a dizer.
    expect(desfechoDoVinculo({ data: { status: 'conflito', item_id_atual: 'item-a' }, error: null }, 'item-a'))
      .toEqual({ acao: 'remover' })
  })

  it('avisa quando a nota vinculou o código a OUTRA peça, trazendo a peça oficial', () => {
    // Alguem bipou a peca errada. O vinculo da nota vence — e a divergencia
    // tem que aparecer, senao some sem ninguem saber que houve engano.
    expect(desfechoDoVinculo({ data: { status: 'conflito', item_id_atual: 'item-b' }, error: null }, 'item-a'))
      .toEqual({ acao: 'remover', aviso: 'divergente', itemIdOficial: 'item-b' })
  })

  it('mantém na fila, sem aviso, quando não deu para falar com o banco', () => {
    expect(desfechoDoVinculo({ data: null, error: { message: 'TypeError: Failed to fetch' } }, 'item-a'))
      .toEqual({ acao: 'manter' })
  })

  // Recusa não passa na próxima volta: sem o motivo, o vínculo seria reenviado
  // a cada 30 s para sempre sem ninguém saber.
  it('mantém na fila com o motivo quando o banco recusa', () => {
    expect(desfechoDoVinculo({ data: null, error: { code: '23503', message: 'item nao encontrado' } }, 'item-a'))
      .toEqual({ acao: 'manter', recusa: 'item nao encontrado' })
  })
})
