import { describe, it, expect } from 'vitest'
import { paraCsv } from '@/lib/csv'

describe('paraCsv', () => {
  it('escreve cabeçalho e linhas', () => {
    expect(paraCsv([{ nome: 'Camiseta', saldo: 3 }])).toBe('nome,saldo\r\nCamiseta,3')
  })

  it('escapa campo com vírgula', () => {
    expect(paraCsv([{ nome: 'Camiseta, azul' }])).toBe('nome\r\n"Camiseta, azul"')
  })

  it('escapa aspas duplicando', () => {
    expect(paraCsv([{ nome: 'Camiseta "P"' }])).toBe('nome\r\n"Camiseta ""P"""')
  })

  it('escapa quebra de linha', () => {
    expect(paraCsv([{ obs: 'linha1\nlinha2' }])).toBe('obs\r\n"linha1\nlinha2"')
  })

  it('escreve vazio para null e undefined', () => {
    expect(paraCsv([{ a: null, b: undefined }])).toBe('a,b\r\n,')
  })

  it('devolve string vazia para lista vazia', () => {
    expect(paraCsv([])).toBe('')
  })
})
