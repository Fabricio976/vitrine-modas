/**
 * `server-only` é uma trava de BUNDLER: o pacote real não tem implementação, só
 * um campo de exports que faz o build do Next quebrar se um módulo de servidor
 * for parar no bundle do cliente. Fora do Next ele não resolve, e o vitest roda
 * fora do Next.
 *
 * Este stub existe só para o import não explodir no teste. Não está escondendo
 * falha nenhuma: a proteção que importa continua valendo onde ela age, que é no
 * `next build`.
 */
export {}
