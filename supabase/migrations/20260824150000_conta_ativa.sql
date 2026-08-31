-- Defesa em profundidade: `authenticated` deixa de ser suficiente.
--
-- Ate aqui a unica barreira real era o signup estar desligado no painel do
-- Supabase. Toda policy era `to authenticated using (true)`, entao QUALQUER
-- conta que existisse tinha acesso total ao estoque, ao caixa e aos dados
-- pessoais dos clientes do fiado. Como a chave anon e publica por design (vai
-- no bundle JS do site), reabrir o signup por acidente — um clique no painel,
-- alguem mexendo sem saber — bastaria para um estranho virar `authenticated`
-- e ler tudo.
--
-- Agora a conta precisa estar marcada como ativa em profiles. Conta nova
-- nasce com ativo = false e nao le nem escreve absolutamente nada, mesmo com
-- login valido. Liberar um funcionario passa a ser um UPDATE explicito nessa
-- coluna, feito pelo painel (service_role) — de proposito fora do alcance do
-- proprio app, para que uma sessao comprometida nao consiga se perpetuar
-- liberando outras contas.

alter table public.profiles
  add column if not exists ativo boolean not null default false;

-- As contas que existem hoje foram criadas a mao no painel, entao sao
-- legitimas. Liberar todas ANTES de trocar as policies abaixo — na ordem
-- inversa, o proprio dono perderia o acesso no instante do push.
update public.profiles set ativo = true;

comment on column public.profiles.ativo is
  'Conta liberada para usar o sistema. Nasce false: criar login nao concede acesso. Alterar so pelo painel (service_role).';

-- security definer de proposito: a policy de profiles chama esta funcao, que
-- por sua vez le profiles. Sem definer a leitura interna passaria pela propria
-- policy e o Postgres recusaria a query por recursao infinita.
-- stable deixa o planner avaliar uma vez por query, nao uma vez por linha.
create or replace function public.conta_ativa()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid()
       and ativo
  )
$$;

revoke execute on function public.conta_ativa() from public, anon;
grant  execute on function public.conta_ativa() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Policies: `using (true)` vira `using (public.conta_ativa())`.
--
-- As views de relatorio (vw_vendas_mes, vw_saldo_cliente, etc.) nao precisam
-- de nada aqui: todas foram criadas com `security_invoker = true`, entao ja
-- herdam a RLS das tabelas base — o aperto abaixo alcanca as views de graca.
-- ---------------------------------------------------------------------------

-- profiles vira so-leitura: o app nunca escreve nesta tabela (so o trigger
-- handle_new_user, que e security definer e portanto passa por cima da RLS),
-- e e aqui que mora a coluna que concede acesso.
drop policy if exists "autenticado_tudo" on public.profiles;
create policy "conta_ativa_le" on public.profiles
  for select to authenticated using (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.marcas;
create policy "conta_ativa_tudo" on public.marcas
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.tipos_peca;
create policy "conta_ativa_tudo" on public.tipos_peca
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.vendas;
create policy "conta_ativa_tudo" on public.vendas
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.venda_itens;
create policy "conta_ativa_tudo" on public.venda_itens
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.movimentos_estoque;
create policy "conta_ativa_tudo" on public.movimentos_estoque
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.configuracoes;
create policy "conta_ativa_tudo" on public.configuracoes
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.clientes;
create policy "conta_ativa_tudo" on public.clientes
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.venda_pagamentos;
create policy "conta_ativa_tudo" on public.venda_pagamentos
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

drop policy if exists "autenticado_tudo" on public.pagamentos_fiado;
create policy "conta_ativa_tudo" on public.pagamentos_fiado
  for all to authenticated using (public.conta_ativa()) with check (public.conta_ativa());

-- itens_estoque continua so-leitura (20260819130000_seguranca_itens_estoque):
-- escrita passa exclusivamente pelas RPCs, cobertas pelo trigger mais abaixo.
drop policy if exists "autenticado_le" on public.itens_estoque;
create policy "conta_ativa_le" on public.itens_estoque
  for select to authenticated using (public.conta_ativa());

-- ---------------------------------------------------------------------------
-- Trigger de escrita: a RLS sozinha nao fecha o buraco.
--
-- As RPCs de negocio (registrar_venda, importar_nota, dar_entrada, fundir_*,
-- receber_pagamento_fiado, ...) sao `security definer` e tem grant para
-- `authenticated` — elas rodam com os privilegios do dono e por isso passam
-- por cima das policies acima. Cada uma so checa `auth.uid() is null`, o que
-- uma conta nova satisfaz sem problema: ela TEM uid, so nao tem permissao.
--
-- Cobrir isso reescrevendo o corpo das onze funcoes seria um diff enorme e
-- fragil. Um trigger por tabela alcanca todas de uma vez, inclusive as que
-- forem escritas no futuro, e roda mesmo dentro de security definer.
-- `for each statement`: a checagem nao olha a linha, entao nao ha motivo para
-- pagar por uma execucao por registro.
-- ---------------------------------------------------------------------------

create or replace function public.bloquear_conta_inativa()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = service_role, painel ou a propria migration rodando.
  -- Nao e um usuario logado, entao nao e o caso que este trigger vigia: as
  -- RPCs ja recusam uid nulo por conta propria e a RLS ja barra o anonimo.
  if auth.uid() is not null and not public.conta_ativa() then
    raise exception 'conta sem acesso liberado'
      using hint = 'Peca ao responsavel para ativar esta conta no painel.';
  end if;
  return null;
end $$;

revoke execute on function public.bloquear_conta_inativa() from public, anon;

-- `create trigger` nao aceita `if not exists`, entao o drop antes de cada um
-- mantem a migration re-executavel — a CLI aplica uma vez, mas uma restauracao
-- de backup ou um `db reset` passariam por aqui de novo.
do $$
declare
  v_tabela text;
begin
  foreach v_tabela in array array[
    'itens_estoque', 'movimentos_estoque', 'vendas', 'venda_itens',
    'venda_pagamentos', 'pagamentos_fiado', 'clientes', 'marcas',
    'tipos_peca', 'configuracoes'
  ] loop
    execute format('drop trigger if exists conta_ativa_escreve on public.%I', v_tabela);
    execute format(
      'create trigger conta_ativa_escreve
         before insert or update or delete on public.%I
         for each statement execute function public.bloquear_conta_inativa()',
      v_tabela
    );
  end loop;
end $$;
