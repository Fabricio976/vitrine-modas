-- Row Level Security em todas as tabelas.
--
-- Todos os funcionarios tem exatamente a mesma permissao (decisao de design):
-- a loja usa uma conta unica compartilhada. O que a RLS entrega aqui nao e
-- separacao entre funcionarios — e bloquear a internet nao autenticada, que
-- de outra forma alcancaria a API REST do Supabase diretamente.

alter table public.profiles            enable row level security;
alter table public.marcas              enable row level security;
alter table public.tipos_peca          enable row level security;
alter table public.itens_estoque       enable row level security;
alter table public.vendas              enable row level security;
alter table public.venda_itens         enable row level security;
alter table public.movimentos_estoque  enable row level security;
alter table public.configuracoes       enable row level security;

create policy "autenticado_tudo" on public.profiles           for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.marcas             for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.tipos_peca         for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.itens_estoque      for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.vendas             for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.venda_itens        for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.movimentos_estoque for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.configuracoes      for all to authenticated using (true) with check (true);

-- Toda conta criada no painel do Supabase ganha automaticamente sua linha em
-- profiles — sem isso, as FKs de usuario_id em vendas e movimentos quebrariam
-- no primeiro uso e ninguem entenderia o porque.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nome)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'nome', ''), split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
