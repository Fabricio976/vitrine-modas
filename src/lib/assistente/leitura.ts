import type { LinhaEstoque } from '@/lib/estoque/tipos.ts'
import { normalizar } from '@/lib/texto.ts'
import type { FonteDeDados } from './fonte-dados.ts'

type FiltroBusca = {
  marca?: string
  tipo?: string
  tamanho?: string
  precoMin?: number
  precoMax?: number
  semModelo?: boolean
  pendenteTamanho?: boolean
}

/** O que o modelo recebe de cada peça. Enxuto de propósito: o resto é ruído. */
function enxugar(item: LinhaEstoque) {
  return {
    itemId: item.id,
    marca: item.marca, marcaId: item.marcaId,
    tipo: item.tipo, tipoId: item.tipoId,
    modelo: item.modelo,
    tamanho: item.tamanho,
    preco: item.preco,
    saldo: item.saldo,
    pendenteTamanho: item.pendenteTamanho,
  }
}

function casa(item: LinhaEstoque, f: FiltroBusca): boolean {
  if (f.marca && normalizar(item.marca) !== normalizar(f.marca)) return false
  if (f.tipo && normalizar(item.tipo) !== normalizar(f.tipo)) return false
  if (f.tamanho && normalizar(item.tamanho ?? '') !== normalizar(f.tamanho)) return false
  if (f.precoMin !== undefined && item.preco < f.precoMin) return false
  if (f.precoMax !== undefined && item.preco > f.precoMax) return false
  if (f.semModelo && item.modelo) return false
  if (f.pendenteTamanho && !item.pendenteTamanho) return false
  return true
}

/**
 * Executa uma ferramenta de LEITURA do assistente.
 *
 * Só leitura passa por aqui. Ferramenta de escrita nunca executa: ela vira
 * proposta, que só é aplicada depois que a pessoa confirma na tela. É isso que
 * mantém texto vindo de PDF de fornecedor ou de página web longe de qualquer
 * escrita no banco.
 *
 * Nome desconhecido lança de propósito: seria erro de programação, e
 * devolver `{}` faria o modelo seguir conversando com uma resposta vazia sem
 * ninguém perceber.
 *
 * `dados` chega por parâmetro para este módulo não saber em que runtime está:
 * no Next vem das server actions, na Edge Function vem de um cliente Deno. Ver
 * `FonteDeDados`.
 */
export async function executarLeitura(
  nome: string,
  args: Record<string, unknown>,
  dados: FonteDeDados,
): Promise<unknown> {
  switch (nome) {
    case 'buscar_pecas': {
      const filtro = args as FiltroBusca
      const estoque = await dados.listarEstoque()
      const pecas = estoque.filter((i) => casa(i, filtro)).map(enxugar)
      return { pecas, total: pecas.length }
    }

    case 'listar_marcas':
      return { marcas: await dados.listarMarcas() }

    case 'listar_tipos':
      return { tipos: await dados.listarTipos() }

    case 'listar_pecas_sem_custo':
      return { pecas: await dados.listarPecasSemCusto() }

    case 'listar_operacoes_recentes':
      return { operacoes: await dados.listarOperacoesRecentes() }

    case 'pesquisar_na_web':
      return dados.pesquisarNaWeb(String(args.consulta ?? ''))

    default:
      throw new Error(`Ferramenta de leitura desconhecida: ${nome}`)
  }
}
