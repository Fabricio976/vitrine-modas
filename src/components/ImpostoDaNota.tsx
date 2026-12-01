import { ALIQUOTA_INTERNA_PB, antecipacaoIcms } from '@/lib/estoque/preco'
import { comoPercentual } from '@/lib/moeda'

/**
 * Explica de onde vem o imposto por fora de uma nota e avisa das linhas em que
 * ele não dá para derivar. Recebe o ICMS de cada linha, não o imposto já
 * calculado, para que a explicação sempre mostre o que a nota trouxe — o
 * percentual digitado para as linhas sem ICMS não entra aqui.
 *
 * `semAviso` esconde o alerta das linhas sem ICMS, para a tela que aplica um
 * imposto fixo a elas e não tem campo para o usuário informar um.
 */
export function ImpostoDaNota({ icms, semAviso = false }: { icms: (number | null)[]; semAviso?: boolean }) {
  const derivados = [...new Set(icms.flatMap((i) => {
    const p = antecipacaoIcms(i)
    return p === null ? [] : [p]
  }))].sort((a, b) => a - b)
  const semIcms = icms.filter((i) => antecipacaoIcms(i) === null).length

  return (
    <>
      {derivados.length > 0 && (
        <div className="text-xs text-txt3">
          Imposto por fora{' '}
          <strong>
            {derivados.length === 1
              ? `${comoPercentual(derivados[0])}%`
              : `de ${comoPercentual(derivados[0])}% a ${comoPercentual(derivados[derivados.length - 1])}%`}
          </strong>
          , da própria nota: {ALIQUOTA_INTERNA_PB}% da Paraíba menos o ICMS que o fornecedor já
          recolheu.
        </div>
      )}

      {semIcms > 0 && !semAviso && (
        <div className="aviso atencao">
          <span className="icone">!</span>
          <span>
            <strong>
              {semIcms === icms.length
                ? 'Esta nota não traz o ICMS'
                : `${semIcms} de ${icms.length} linhas sem ICMS na nota`}
            </strong>
            Sem a alíquota que o fornecedor recolheu não dá para derivar a antecipação. Informe
            abaixo o imposto por fora {semIcms === icms.length ? 'desta nota' : 'dessas linhas'}.
          </span>
        </div>
      )}
    </>
  )
}
