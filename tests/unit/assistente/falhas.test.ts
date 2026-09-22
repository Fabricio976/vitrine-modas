import { describe, it, expect } from 'vitest'
import {
  classificarFalha, ehIndisponibilidade, motivoDominante, MENSAGEM_DA_FALHA,
} from '@/lib/assistente/falhas'

/**
 * As mensagens abaixo são as que a API do Gemini devolveu de verdade em
 * 2026-09-21, copiadas do log do servidor. Inventar a string aqui esvaziaria o
 * teste: o que se está checando é o formato real do erro, que é onde a
 * classificação erra quando o Google muda o texto.
 */
const COTA_DIARIA = '{"error":{"code":429,"message":"You exceeded your current quota, please check your '
  + 'plan and billing details. \n* Quota exceeded for metric: '
  + 'generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, '
  + 'model: gemini-3.6-flash\nPlease retry in 13.228183764s.","status":"RESOURCE_EXHAUSTED",'
  + '"details":[{"@type":"type.googleapis.com/google.rpc.QuotaFailure","violations":[{"quotaId":'
  + '"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}'

const CONGESTIONADO = '{"error":{"code":503,"message":"This model is currently experiencing high '
  + 'demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'

const NAO_EXISTE = '{"error":{"code":404,"message":"This model models/gemini-2.5-flash is not found '
  + 'for API version v1beta, or is not supported for generateContent.","status":"NOT_FOUND"}}'

const ABORTADO = 'This operation was aborted'

describe('classificarFalha', () => {
  it('separa a cota do DIA da do minuto pelo quotaId', () => {
    expect(classificarFalha(COTA_DIARIA)).toBe('cota_diaria')
    expect(classificarFalha(
      '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"violations":[{"quotaId":'
      + '"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]}]}}',
    )).toBe('limite_por_minuto')
  })

  it('não confunde a cota do dia com demora, mesmo o texto dizendo "retry in 13s"', () => {
    expect(classificarFalha(COTA_DIARIA)).not.toBe('demorou')
  })

  it('reconhece congestionamento', () => {
    expect(classificarFalha(CONGESTIONADO)).toBe('congestionado')
  })

  it('reconhece o abort do relógio', () => {
    expect(classificarFalha(ABORTADO)).toBe('demorou')
    expect(classificarFalha('The operation timed out')).toBe('demorou')
  })

  it('trata modelo inexistente, chave inválida e env faltando como configuração', () => {
    expect(classificarFalha(NAO_EXISTE)).toBe('configuracao')
    expect(classificarFalha('API key not valid. Please pass a valid API key.')).toBe('configuracao')
    expect(classificarFalha('GEMINI_API_KEY não configurada.')).toBe('configuracao')
  })

  it('reconhece filtro de conteúdo e resposta vazia', () => {
    expect(classificarFalha('Pedido barrado pelo filtro do modelo (SAFETY).')).toBe('sem_resposta')
    expect(classificarFalha('Modelo parou sem responder (MAX_TOKENS).')).toBe('sem_resposta')
    expect(classificarFalha('Modelo devolveu resposta vazia.')).toBe('sem_resposta')
  })

  it('cai em desconhecido quando não reconhece nada', () => {
    expect(classificarFalha('socket hang up')).toBe('desconhecido')
  })
})

describe('ehIndisponibilidade', () => {
  it('troca de modelo em falha de disponibilidade', () => {
    for (const motivo of ['cota_diaria', 'limite_por_minuto', 'congestionado', 'demorou'] as const) {
      expect(ehIndisponibilidade(motivo)).toBe(true)
    }
  })

  it('NÃO troca de modelo em erro nosso ou do pedido — trocar esconderia o bug', () => {
    for (const motivo of ['configuracao', 'sem_resposta', 'desconhecido'] as const) {
      expect(ehIndisponibilidade(motivo)).toBe(false)
    }
  })
})

describe('motivoDominante', () => {
  it('o caso de 2026-09-21: cota no principal + relógio no reserva conta como cota', () => {
    // Antes disto a tela dizia "demorou demais" e a pessoa tentaria a tarde
    // inteira, sem saber que o limite do dia tinha acabado.
    expect(motivoDominante(['cota_diaria', 'demorou'])).toBe('cota_diaria')
  })

  it('problema de configuração vence tudo — ninguém na loja resolve esperando', () => {
    expect(motivoDominante(['cota_diaria', 'configuracao'])).toBe('configuracao')
  })

  it('fora as exceções, vale onde a fila desistiu', () => {
    expect(motivoDominante(['congestionado', 'demorou'])).toBe('demorou')
    expect(motivoDominante(['demorou', 'congestionado'])).toBe('congestionado')
  })

  it('sem motivo nenhum, não inventa', () => {
    expect(motivoDominante([])).toBe('desconhecido')
  })
})

describe('MENSAGEM_DA_FALHA', () => {
  it('só manda tentar de novo quando tentar de novo resolve', () => {
    expect(MENSAGEM_DA_FALHA.cota_diaria).not.toMatch(/tente de novo/i)
    expect(MENSAGEM_DA_FALHA.configuracao).toMatch(/tentar de novo não resolve/i)
    expect(MENSAGEM_DA_FALHA.congestionado).toMatch(/tente de novo/i)
    expect(MENSAGEM_DA_FALHA.demorou).toMatch(/tente de novo/i)
  })

  it('diz quando o assistente volta, em vez de deixar a pessoa adivinhando', () => {
    expect(MENSAGEM_DA_FALHA.cota_diaria).toMatch(/amanhã/i)
  })

  it('toda mensagem é uma frase inteira, sem jargão de API', () => {
    for (const texto of Object.values(MENSAGEM_DA_FALHA)) {
      expect(texto).not.toMatch(/\b(429|503|quota|token|API)\b/i)
      expect(texto.trim()).toMatch(/[.!]$/)
    }
  })
})
