import { describe, it, expect, vi, afterEach } from 'vitest'
import { gerarId } from '@/lib/id'

const REGEX_UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('gerarId', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('usa crypto.randomUUID quando disponível', () => {
    const espiao = vi.spyOn(crypto, 'randomUUID')
    const id = gerarId()
    expect(espiao).toHaveBeenCalled()
    expect(id).toMatch(REGEX_UUID_V4)
  })

  it('cai para getRandomValues quando randomUUID não existe (contexto inseguro)', () => {
    vi.stubGlobal('crypto', {
      randomUUID: undefined,
      getRandomValues: crypto.getRandomValues.bind(crypto),
    })

    const id = gerarId()
    expect(id).toMatch(REGEX_UUID_V4)

    vi.unstubAllGlobals()
  })

  it('gera ids diferentes a cada chamada', () => {
    expect(gerarId()).not.toBe(gerarId())
  })
})
