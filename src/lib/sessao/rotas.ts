import type { Veredito } from '@/lib/sessao/portao'

/**
 * Para onde ir depois do veredito, ou null para ficar onde está.
 *
 * Substitui os dois redirects que o proxy fazia. 'indefinido' devolve null de
 * propósito: sem internet a loja continua usando o app (a venda é gravada na
 * fila local), e mandar para o login aqui transformaria "sem internet" em
 * "você não está logado".
 */
export function rotaAposVeredito(veredito: Veredito, caminhoAtual: string): string | null {
  const noLogin = caminhoAtual.startsWith('/login')

  if (veredito.estado === 'sem-sessao') {
    if (noLogin) return null
    // Só quem tinha sessão recebe o aviso de expiração; para quem nunca logou
    // aquele texto seria falso.
    return veredito.motivo === 'expirou' ? '/login?motivo=sessao' : '/login'
  }
  if (veredito.estado === 'liberado') return noLogin ? '/' : null
  return null
}
