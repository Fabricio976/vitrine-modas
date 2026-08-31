import { describe, it, expect } from 'vitest'
import { envolverFetcher, SessaoAusente } from '@/lib/sessao/swr'
import type { Veredito } from '@/lib/sessao/portao'

const sempre = (v: Veredito) => async () => v

describe('envolverFetcher', () => {
  it('libera a busca quando a sessão está boa', async () => {
    const original = async (chave: string) => `dados:${chave}`
    const comGate = envolverFetcher(original, sempre({ estado: 'liberado' }))
    await expect(comGate('estoque:lista')).resolves.toBe('dados:estoque:lista')
  })

  it('não deixa a busca sair quando não há sessão', async () => {
    let chamou = false
    const original = async () => { chamou = true; return 'x' }
    const comGate = envolverFetcher(original, sempre({ estado: 'sem-sessao', motivo: 'expirou' }))

    await expect(comGate()).rejects.toBeInstanceOf(SessaoAusente)
    expect(chamou).toBe(false)
  })

  it('offline: deixa a busca sair e falhar com o erro REAL de rede', async () => {
    const erroReal = new Error('Failed to fetch')
    const original = async () => { throw erroReal }
    const comGate = envolverFetcher(
      original,
      sempre({ estado: 'indefinido', motivo: 'rede', erro: new Error('sem rede') }),
    )

    // O erro que chega na tela tem que ser o da rede, não um erro sintético
    // do portão — senão o AvisoErro mostraria a causa errada.
    await expect(comGate()).rejects.toBe(erroReal)
  })

  it('repassa todos os argumentos do fetcher original', async () => {
    const original = async (a: number, b: number) => a + b
    const comGate = envolverFetcher(original, sempre({ estado: 'liberado' }))
    await expect(comGate(2, 3)).resolves.toBe(5)
  })
})
