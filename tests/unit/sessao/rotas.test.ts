import { describe, it, expect } from 'vitest'
import { rotaAposVeredito } from '@/lib/sessao/rotas'

const liberado = { estado: 'liberado' } as const
const expirou = { estado: 'sem-sessao', motivo: 'expirou' } as const
const ausente = { estado: 'sem-sessao', motivo: 'ausente' } as const
const semRede = { estado: 'indefinido', motivo: 'rede', erro: new Error('x') } as const

describe('rotaAposVeredito', () => {
  it('sessão que expirou vai para o login avisando o motivo', () => {
    expect(rotaAposVeredito(expirou, '/estoque')).toBe('/login?motivo=sessao')
  })

  it('quem nunca logou vai para o login SEM o aviso de expiração', () => {
    // O /login mostra "Sua sessão expirou" quando vê motivo=sessao. Dizer isso
    // a quem nunca entrou seria mentira.
    expect(rotaAposVeredito(ausente, '/estoque')).toBe('/login')
  })

  it('sem sessão já no login não redireciona (evita laço)', () => {
    expect(rotaAposVeredito(expirou, '/login')).toBeNull()
    expect(rotaAposVeredito(ausente, '/login?motivo=sessao')).toBeNull()
  })

  it('logado no login volta para a tela de vender', () => {
    expect(rotaAposVeredito(liberado, '/login')).toBe('/')
  })

  it('logado em tela protegida fica onde está', () => {
    expect(rotaAposVeredito(liberado, '/estoque')).toBeNull()
  })

  it('sem rede NUNCA manda para o login', () => {
    expect(rotaAposVeredito(semRede, '/estoque')).toBeNull()
    expect(rotaAposVeredito(semRede, '/')).toBeNull()
  })
})
