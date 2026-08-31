import { describe, it, expect } from 'vitest'
import { mensagemFilaPendente } from '@/lib/sessao/mensagens'

describe('mensagemFilaPendente', () => {
  it('não diz nada quando a fila está vazia', () => {
    expect(mensagemFilaPendente(0)).toBeNull()
    expect(mensagemFilaPendente(-1)).toBeNull()
  })

  it('singular', () => {
    expect(mensagemFilaPendente(1)).toBe('1 venda esperando para subir — entre novamente para enviá-la')
  })

  it('plural', () => {
    expect(mensagemFilaPendente(3)).toBe('3 vendas esperando para subir — entre novamente para enviá-las')
  })
})
