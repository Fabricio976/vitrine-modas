-- Cria o profile de contas que ja existiam antes do trigger on_auth_user_created.
--
-- O trigger so vale para contas criadas DEPOIS dele. Quem criou a conta da loja
-- no painel antes de aplicar as migracoes fica sem linha em profiles, e ai toda
-- RPC falha com violacao de FK em movimentos_estoque.usuario_id — um erro cuja
-- mensagem nao aponta para a causa. Idempotente de proposito: roda de novo sem
-- efeito, e cobre o mesmo cenario na migracao para o projeto da proprietaria.
insert into public.profiles (id, nome)
select
  u.id,
  coalesce(
    nullif(u.raw_user_meta_data->>'nome', ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Funcionario'
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
