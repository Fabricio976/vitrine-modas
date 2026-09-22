import 'server-only'
import { listarEstoque, listarPecasSemCusto } from '@/actions/estoque'
import { listarMarcas, listarTipos } from '@/actions/catalogo'
import { listarOperacoesRecentes } from './operacoes'
import { pesquisarNaWeb } from './busca-web'
import type { FonteDeDados } from './fonte-dados'

/**
 * A `FonteDeDados` servida pelo Next, a partir das server actions que o resto
 * do app já usa. A sessão e a RLS vêm de `criarClienteServidor`, dentro de cada
 * action — nada de especial acontece aqui.
 *
 * `incluirZerados` é sempre verdadeiro porque o assistente também precisa
 * enxergar peça com saldo zero: corrigir o cadastro de uma peça que acabou é
 * pedido comum, e escondê-la faria o modelo dizer que ela não existe.
 */
export const fonteNext: FonteDeDados = {
  listarEstoque: () => listarEstoque({ incluirZerados: true }),
  listarMarcas,
  listarTipos,
  listarPecasSemCusto,
  listarOperacoesRecentes: () => listarOperacoesRecentes(),
  pesquisarNaWeb,
}
