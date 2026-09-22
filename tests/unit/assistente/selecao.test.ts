import { describe, it, expect } from 'vitest'
import { idsDaProposta, idsSelecionados } from '@/lib/assistente/selecao'
import type { Proposta } from '@/lib/assistente/tipos'

const proposta = (): Proposta => ({
  acao: 'editar_cadastro',
  resumo: '2 peças',
  reversivel: true,
  itens: [
    { itemId: 'i1', descricao: 'A', campo: 'tipo', de: 'Shorts', para: 'Board', fundeCom: null },
    { itemId: 'i1', descricao: 'A', campo: 'preço', de: '160,00', para: '189,90', fundeCom: null },
    { itemId: 'i2', descricao: 'B', campo: 'tipo', de: 'Shorts', para: 'Board', fundeCom: null },
  ],
  payload: [],
  fonteWeb: null,
})

describe('idsDaProposta', () => {
  // Uma peça pode gerar várias linhas (tipo E preço). A seleção é por PEÇA,
  // senão a pessoa conseguiria pedir "muda o preço mas não o tipo" — que a RPC
  // não sabe fazer, porque edita o cadastro da peça inteiro.
  it('não repete a peça que aparece em mais de uma linha', () => {
    expect(idsDaProposta(proposta())).toEqual(['i1', 'i2'])
  })
})

describe('idsSelecionados', () => {
  it('começa com tudo marcado', () => {
    expect(idsSelecionados(proposta(), new Set())).toEqual(['i1', 'i2'])
  })

  it('remove o que foi desmarcado', () => {
    expect(idsSelecionados(proposta(), new Set(['i1']))).toEqual(['i2'])
  })

  it('devolve vazio quando tudo foi desmarcado', () => {
    expect(idsSelecionados(proposta(), new Set(['i1', 'i2']))).toEqual([])
  })
})
