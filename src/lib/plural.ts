/**
 * Concordância de número para o texto das telas.
 *
 * Deliberadamente NÃO usa `Intl.PluralRules`: o CLDR de português classifica
 * zero como `one` (`i = 0..1`), então `select(0)` devolveria a forma singular e
 * "0 peças" viraria "0 peça" em toda a loja. A regra que o app sempre escreveu
 * à mão é "singular só no 1", e é ela que continua aqui.
 */

/** A palavra na forma certa para a quantidade, sem o número na frente. */
export function flexionar(quantidade: number, singular: string, formaPlural?: string): string {
  return quantidade === 1 ? singular : formaPlural ?? `${singular}s`
}

/** Quantidade e palavra juntas: "1 peça", "3 peças", "2 itens". */
export function plural(quantidade: number, singular: string, formaPlural?: string): string {
  return `${quantidade} ${flexionar(quantidade, singular, formaPlural)}`
}
