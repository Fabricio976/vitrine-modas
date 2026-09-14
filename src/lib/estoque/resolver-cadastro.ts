import { normalizar } from '@/lib/texto'
import { criarMarca, acharOuCriarTipo, type Marca, type TipoPeca } from '@/actions/catalogo'

/**
 * O fluxo "achar a marca, ou criar, ou perguntar se não é aquela parecida".
 *
 * Estava copiado nas quatro telas que cadastram peça (lançar mercadoria,
 * editar tamanho, editar peça, conferir nota), e cada cópia precisava ser
 * corrigida junto — a sugestão de marca parecida existe justamente para o
 * cadastro não rachar em duas marcas iguais, então divergir aqui custa caro.
 *
 * `sugestao` não é erro: é a pergunta que a tela faz antes de criar uma marca
 * nova parecida com uma existente. Quem chama decide entre reapresentar com
 * `escolhida` (aceitou) ou `forcarNova` (é outra marca mesmo).
 */
export type ResolucaoMarca =
  | { estado: 'ok'; marca: Marca; criada: boolean }
  | { estado: 'sugestao'; sugestao: Marca }
  | { estado: 'erro'; erro: string }

export async function resolverMarca(
  texto: string,
  conhecidas: Marca[],
  opts?: { forcarNova?: boolean; escolhida?: Marca },
): Promise<ResolucaoMarca> {
  if (opts?.escolhida) return { estado: 'ok', marca: opts.escolhida, criada: false }

  const nome = texto.trim()
  const existente = conhecidas.find((m) => normalizar(m.nome) === normalizar(nome))
  if (existente) return { estado: 'ok', marca: existente, criada: false }

  const resp = await criarMarca(nome, opts?.forcarNova ?? false)
  if (resp.erro) return { estado: 'erro', erro: resp.erro }
  if (resp.sugestao) return { estado: 'sugestao', sugestao: resp.sugestao }
  // Sem marca, sem sugestão e sem erro é contrato quebrado, não caso normal:
  // vira erro visível em vez de seguir com uma marca indefinida.
  if (!resp.marca) return { estado: 'erro', erro: 'Não foi possível cadastrar a marca.' }

  return { estado: 'ok', marca: resp.marca, criada: true }
}

export type ResolucaoTipo =
  | { estado: 'ok'; tipo: TipoPeca; criado: boolean }
  | { estado: 'erro'; erro: string }

/** Sem etapa de sugestão: o dicionário de tipos é pequeno e já vem semeado. */
export async function resolverTipo(texto: string, conhecidos: TipoPeca[]): Promise<ResolucaoTipo> {
  const resp = await acharOuCriarTipo(texto.trim())
  const tipo = resp.tipo

  if (resp.erro || !tipo) {
    return { estado: 'erro', erro: resp.erro ?? 'Não foi possível cadastrar o tipo de peça.' }
  }

  return { estado: 'ok', tipo, criado: !conhecidos.some((t) => t.id === tipo.id) }
}
