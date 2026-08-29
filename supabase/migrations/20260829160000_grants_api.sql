-- Restaura os privilegios basicos de tabela para authenticated/service_role.
--
-- Em projetos Supabase mais antigos isso vinha de fabrica (bootstrap do
-- projeto). Neste projeto a opcao "Expor automaticamente novas tabelas" foi
-- desligada de proposito na criacao (seguindo a recomendacao do proprio
-- Supabase de controlar acesso manualmente) — mas essa opcao tambem e quem
-- concede o GRANT basico pras roles da API, nao so a exposicao no schema
-- cache. Sem o GRANT, a RLS nem entra em jogo: o Postgres barra a query
-- antes disso, pra qualquer role, inclusive service_role (que deveria ter
-- acesso total). RLS continua sendo quem decide QUAIS linhas/operacoes sao
-- permitidas — este GRANT so abre a porta pra essa regra ser avaliada.
--
-- anon nao recebe nada aqui: o app e todo atras de login (nunca le o schema
-- public antes de autenticar), entao nao ha necessidade.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete
  on all tables in schema public
  to authenticated;

grant all privileges
  on all tables in schema public
  to service_role;

-- Cobre tabelas/views futuras, pra nao cair na mesma pegadinha de novo.
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;

alter default privileges in schema public
  grant all privileges on tables to service_role;
