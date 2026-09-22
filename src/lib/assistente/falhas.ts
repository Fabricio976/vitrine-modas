/**
 * Por que a conversa falhou — e o que dizer para quem está no balcão.
 *
 * Quem atende não vai ler "429 RESOURCE_EXHAUSTED": precisa saber uma coisa só
 * — tentar de novo agora, esperar um pouco, ou nem insistir hoje. Por isso a
 * causa técnica vira um motivo, e cada motivo tem uma frase própria.
 *
 * Fica fora de `conversa.ts` para ser testável sem subir o SDK do Gemini: as
 * mensagens abaixo são strings reais capturadas contra a API.
 */
export type MotivoFalha =
  | 'cota_diaria'
  | 'limite_por_minuto'
  | 'congestionado'
  | 'demorou'
  | 'sem_resposta'
  | 'configuracao'
  | 'desconhecido'

/**
 * Classifica pela mensagem porque é o que sobra depois que o SDK embrulha a
 * resposta HTTP: o corpo JSON do Google vem inteiro dentro de `Error.message`,
 * com `code`, `status` e — no caso de cota — o `quotaId`, que é o único lugar
 * que diz se o limite estourado é o do dia ou o do minuto.
 */
export function classificarFalha(causa: string): MotivoFalha {
  if (/\b429\b|RESOURCE_EXHAUSTED/i.test(causa)) {
    // `GenerateRequestsPerDayPerProjectPerModel-FreeTier` é o teto diário: só
    // reabre na virada do dia. Sem `PerDay`, é o teto por minuto, que passa
    // sozinho — a diferença muda o que a pessoa faz em seguida.
    return /PerDay/i.test(causa) ? 'cota_diaria' : 'limite_por_minuto'
  }

  if (/\b503\b|UNAVAILABLE|high demand|overloaded/i.test(causa)) return 'congestionado'

  if (/abort|timeout|timed out/i.test(causa)) return 'demorou'

  // Filtro de conteúdo ou corte no limite de tokens. Aqui "tente de novo" seria
  // mentira: o mesmo texto barra de novo. O que resolve é reformular.
  if (/barrad[oa] pelo filtro|parou sem responder|resposta vazia/i.test(causa)) return 'sem_resposta'

  // Modelo que não existe, chave errada, argumento inválido, env faltando:
  // nada disso melhora esperando, e insistir só gasta o tempo de quem atende.
  if (/\b(400|401|403|404)\b|API key not valid|PERMISSION_DENIED|NOT_FOUND|INVALID_ARGUMENT|não configurada/i
    .test(causa)) return 'configuracao'

  return 'desconhecido'
}

/** Motivos em que vale tentar OUTRO modelo da fila: o problema é de disponibilidade,
 * não do pedido nem do nosso código. */
const INDISPONIBILIDADE: ReadonlySet<MotivoFalha> = new Set<MotivoFalha>([
  'cota_diaria', 'limite_por_minuto', 'congestionado', 'demorou',
])

export function ehIndisponibilidade(motivo: MotivoFalha): boolean {
  return INDISPONIBILIDADE.has(motivo)
}

/**
 * Qual motivo contar quando cada modelo da fila falhou por um motivo diferente.
 *
 * Normalmente vale o último, que foi onde a fila desistiu. As duas exceções são
 * os motivos que mudam o que a pessoa deve FAZER, e por isso não podem sumir
 * atrás de um "tente de novo": configuração (ninguém na loja resolve) e cota do
 * dia (não adianta insistir até amanhã). Foi exatamente o que aconteceu em
 * 2026-09-21: cota estourada no principal e relógio estourado no reserva, e a
 * tela dizia só "demorou demais" — a pessoa tentaria a tarde inteira.
 */
export function motivoDominante(motivos: MotivoFalha[]): MotivoFalha {
  if (motivos.length === 0) return 'desconhecido'
  if (motivos.includes('configuracao')) return 'configuracao'
  if (motivos.includes('cota_diaria')) return 'cota_diaria'
  return motivos[motivos.length - 1]
}

export const MENSAGEM_DA_FALHA: Record<MotivoFalha, string> = {
  cota_diaria:
    'O assistente atingiu o limite de uso de hoje e só volta amanhã de manhã. '
    + 'O resto do app continua normal dá para editar a peça pelo Estoque.',
  limite_por_minuto:
    'Pedidos demais em pouco tempo. Espere um minuto e mande de novo.',
  congestionado:
    'O assistente está congestionado agora. Tente de novo em um minuto.',
  demorou:
    'O assistente demorou demais para responder. Tente de novo.',
  sem_resposta:
    'O assistente não conseguiu formular uma resposta para esse pedido. '
    + 'Tente escrever de outro jeito.',
  configuracao:
    'O assistente está fora do ar por um problema de configuração. '
    + 'Tentar de novo não resolve — avise quem cuida do sistema.',
  desconhecido:
    'O assistente não respondeu agora. Tente de novo em instantes.',
}

/**
 * Todos os modelos da fila falharam.
 *
 * Carrega o motivo de CADA um, já classificado, em vez de só as mensagens
 * concatenadas: quem monta a frase da tela precisa saber que o principal
 * estourou a cota do dia mesmo que o reserva tenha parado por outro motivo.
 * Procurar isso depois, com regex na string junta, erra — e erra justamente
 * no caso em que a pessoa mais precisa da informação certa.
 */
export class NenhumModeloRespondeu extends Error {
  readonly motivos: MotivoFalha[]

  constructor(falhas: { modelo: string; causa: string }[]) {
    super(`Nenhum modelo respondeu. ${falhas.map((f) => `${f.modelo}: ${f.causa}`).join(' | ')}`)
    this.name = 'NenhumModeloRespondeu'
    this.motivos = falhas.map((f) => classificarFalha(f.causa))
  }
}
