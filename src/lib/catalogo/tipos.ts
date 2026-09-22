/**
 * Marca e tipo de peça, pelo mesmo motivo de `@/lib/estoque/tipos`: quem só
 * precisa do formato não deve importar `@/actions/catalogo`, que é
 * `'use server'` e arrasta o runtime do Next junto.
 */

export type Marca = { id: string; nome: string }
export type TipoPeca = { id: string; nome: string }
