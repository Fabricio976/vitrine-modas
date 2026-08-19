import { normalizar } from '@/lib/texto'
import { ehTamanho, tipoNaoTemTamanho } from '@/lib/tamanhos'

export type TipoComAliases = { id: string; nome: string; aliases: string[] }
export type Interpretacao = { tipoId: string | null; termoTipo: string; tamanho: string | null }

export function interpretarDescricao(
  descricao: string,
  tipos: TipoComAliases[],
): Interpretacao {
  const palavras = normalizar(descricao).split(' ').filter(Boolean)
  if (palavras.length === 0) return { tipoId: null, termoTipo: '', tamanho: null }

  // O tamanho é a última palavra, quando ela é um tamanho. Tudo entre o tipo e
  // o tamanho é cor e nome de modelo, que esta loja não rastreia.
  const ultima = palavras[palavras.length - 1]
  const tamanho = ehTamanho(ultima) ? ultima : null

  // Alias de duas palavras primeiro ("BOARD OCEAN" tem que ganhar de "BOARD").
  const duasPalavras = palavras.slice(0, 2).join(' ')
  const umaPalavra = palavras[0]

  const porDuas = tipos.find((t) => t.aliases.includes(duasPalavras))
  const porUma = tipos.find((t) => t.aliases.includes(umaPalavra))
  const encontrado = porDuas ?? porUma

  return {
    tipoId: encontrado?.id ?? null,
    termoTipo: porDuas ? duasPalavras : umaPalavra,
    // Boné (e outro tipo sem grade) nunca fica pendente por falta de tamanho
    // na descrição da nota — a peça é sempre UNICO.
    tamanho: encontrado && tipoNaoTemTamanho(encontrado.nome) ? 'UNICO' : tamanho,
  }
}
