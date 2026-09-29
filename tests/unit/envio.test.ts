import { describe, it, expect, vi, beforeEach } from 'vitest'
import { executarEnvio, FALHA_DE_ESCRITA } from '@/lib/useEnvio'

const estado = () => ({ setErro: vi.fn(), setEnviando: vi.fn() })

describe('executarEnvio', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('limpa o erro anterior, liga e desliga o envio e devolve o resultado', async () => {
    const e = estado()

    expect(await executarEnvio(async () => ({ total: 3 }), e, FALHA_DE_ESCRITA)).toEqual({ total: 3 })
    expect(e.setErro.mock.calls).toEqual([[null]])
    expect(e.setEnviando.mock.calls).toEqual([[true], [false]])
  })

  it('resultado com erro vai para a tela e devolve null', async () => {
    const e = estado()

    expect(await executarEnvio(async () => ({ erro: 'Estoque insuficiente.' }), e, FALHA_DE_ESCRITA)).toBeNull()
    expect(e.setErro).toHaveBeenLastCalledWith('Estoque insuficiente.')
    expect(e.setEnviando).toHaveBeenLastCalledWith(false)
  })

  // A rede pode cair DEPOIS do commit: a mensagem de escrita manda conferir antes
  // de repetir, senão um recebimento de fiado entraria duas vezes.
  it('rejeição usa a mensagem de falha e libera o botão', async () => {
    const e = estado()

    const r = await executarEnvio(async () => { throw new TypeError('Failed to fetch') }, e, FALHA_DE_ESCRITA)

    expect(r).toBeNull()
    expect(e.setErro).toHaveBeenLastCalledWith(FALHA_DE_ESCRITA)
    expect(e.setEnviando).toHaveBeenLastCalledWith(false)
    expect(console.error).toHaveBeenCalled()
    expect(FALHA_DE_ESCRITA).toMatch(/confira/i)
  })

  // Resposta perdida é o único caso em que a mudança pode ter entrado sem a tela
  // saber: recarregar é o que deixa a pessoa conferir antes de repetir.
  it('só a resposta perdida chama aoPerderResposta', async () => {
    const aoPerderResposta = vi.fn()

    await executarEnvio(async () => ({ erro: 'Valor maior que a dívida.' }), estado(), FALHA_DE_ESCRITA, { aoPerderResposta })
    expect(aoPerderResposta).not.toHaveBeenCalled()

    await executarEnvio(async () => { throw new TypeError('Failed to fetch') }, estado(), FALHA_DE_ESCRITA, { aoPerderResposta })
    expect(aoPerderResposta).toHaveBeenCalledTimes(1)
  })

  it('ação sem retorno (fluxo que parou no meio sem erro) devolve undefined e não mexe no erro', async () => {
    const e = estado()

    expect(await executarEnvio(async () => undefined, e, FALHA_DE_ESCRITA)).toBeUndefined()
    expect(e.setErro.mock.calls).toEqual([[null]])
  })
})
