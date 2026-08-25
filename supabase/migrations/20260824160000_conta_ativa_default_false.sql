-- Corrige o default de profiles.ativo, que ficou `true` no banco.
--
-- A migration anterior (20260824150000_conta_ativa.sql) declara a coluna como
-- `not null default false` e logo em seguida roda `update profiles set ativo =
-- true` para liberar as contas legitimas que ja existiam. O banco terminou com
-- o default valendo `true` — conferido pelo catalogo exposto no OpenAPI do
-- PostgREST e, na pratica, criando uma conta nova e lendo o valor: nascia
-- liberada. Isso anulava exatamente o ponto da mudanca, porque a conta criada
-- por um estranho ja entrava com acesso a tudo.
--
-- O resto do desenho estava correto e foi verificado com a conta forcada para
-- ativo = false: conta_ativa() devolve false, a RLS barra a leitura, o trigger
-- barra a escrita direta e a escrita via RPC security definer, e a conta nao
-- consegue se auto-liberar. So o default estava errado.
--
-- Explicito e idempotente de proposito: `set default` nao depende de a coluna
-- ter sido criada agora nem do que a migration anterior tentou declarar.

alter table public.profiles
  alter column ativo set default false;
