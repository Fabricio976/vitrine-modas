-- Log do assistente de estoque.
--
-- Existe porque editar_item_estoque não guarda o valor antigo em lugar nenhum
-- (só atualiza atualizado_em): movimento de saldo tem ledger em
-- movimentos_estoque, correção de cadastro não tinha nada. Sem este log,
-- "desfaz a última" dependeria do que o modelo de linguagem lembra da
-- conversa — e um desfazer que restaura um valor inventado é pior que não ter
-- desfazer, porque o dado errado fica com cara de correto.

create table public.operacoes_assistente (
  id           uuid primary key default gen_random_uuid(),
  criado_em    timestamptz not null default now(),
  usuario_id   uuid not null references auth.users(id),
  pedido       text not null,
  acao         text not null,
  resumo       text not null,
  -- false quando a ação não tem volta: fusão de peças (saldos somados),
  -- fusão de marca/tipo, distribuição de grade. Prometer desfazer nesses
  -- casos restauraria saldo errado.
  reversivel   boolean not null default true,
  desfeita_em  timestamptz,
  -- set null: apagar a operação de desfazer (limpeza, expurgo de histórico
  -- antigo) não pode travar por causa deste ponteiro. O que importa guardar é
  -- `desfeita_em`; quem desfez é detalhe.
  desfeita_por uuid references public.operacoes_assistente(id) on delete set null
);

create index operacoes_assistente_criado_idx
  on public.operacoes_assistente (criado_em desc);

create table public.operacoes_assistente_itens (
  id             uuid primary key default gen_random_uuid(),
  operacao_id    uuid not null references public.operacoes_assistente(id) on delete cascade,
  item_id        uuid not null references public.itens_estoque(id),
  campo          text not null,
  valor_anterior jsonb,
  valor_novo     jsonb
);

create index operacoes_assistente_itens_op_idx
  on public.operacoes_assistente_itens (operacao_id);

alter table public.operacoes_assistente enable row level security;
alter table public.operacoes_assistente_itens enable row level security;

-- Só leitura pela policy: a escrita acontece exclusivamente dentro das RPCs
-- security definer, no mesmo espírito de itens_estoque.
create policy operacoes_assistente_leitura on public.operacoes_assistente
  for select to authenticated using (public.conta_ativa());
create policy operacoes_assistente_itens_leitura on public.operacoes_assistente_itens
  for select to authenticated using (public.conta_ativa());

-- Aplica a edição de cadastro proposta pelo assistente.
--
-- O `*_visto` de cada item é o estado que a proposta enxergou quando foi
-- montada. Comparar com o estado real aqui dentro é o que impede a aplicação
-- de sobrescrever uma venda ou uma edição que aconteceu enquanto a pessoa lia
-- a proposta na tela.
create or replace function public.aplicar_edicao_cadastro_assistente(
  p_itens  jsonb,
  p_pedido text,
  p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_op       uuid;
  v_item     jsonb;
  v_id       uuid;
  v_atual    record;
  v_ocupante uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'nenhum item informado'; end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'operacao acima do teto de 50 itens';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, p_pedido, 'editar_cadastro', p_resumo)
  returning id into v_op;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_id := (v_item->>'item_id')::uuid;

    -- for update: segura a linha até o fim da transação, senão duas aplicações
    -- simultâneas passariam as duas pela checagem de "visto".
    select marca_id, tipo_id, preco_venda, tamanho into v_atual
      from itens_estoque where id = v_id and ativo = true for update;

    if not found then raise exception 'peca nao encontrada ou inativa: %', v_id; end if;

    if v_atual.marca_id    <> (v_item->>'marca_id_visto')::uuid
    or v_atual.tipo_id     <> (v_item->>'tipo_id_visto')::uuid
    or v_atual.preco_venda <> (v_item->>'preco_visto')::numeric then
      raise exception 'a peca % mudou desde a proposta', v_id;
    end if;

    -- Detectar fusão ANTES de editar. editar_item_estoque absorve a linha que
    -- ocupa a combinação alvo DENTRO do item editado — quem some é a ocupante,
    -- e o item editado continua ativo. Checar o `ativo` do item editado depois
    -- nunca acusaria fusão nenhuma. Mesma query de conflito da
    -- 20260909120200_editar_item_funde_conflito_ativo.sql.
    select id into v_ocupante
      from itens_estoque
     where marca_id = (v_item->>'marca_id')::uuid
       and tipo_id  = (v_item->>'tipo_id')::uuid
       and tamanho is not distinct from v_atual.tamanho
       and preco_venda = (v_item->>'preco')::numeric
       and id <> v_id;

    if v_ocupante is not null then
      update operacoes_assistente set reversivel = false where id = v_op;
    end if;

    -- O valor ANTERIOR sai daqui, do banco, dentro da transação. Nunca do
    -- modelo e nunca do client: é ele que o desfazer vai restaurar.
    insert into operacoes_assistente_itens
      (operacao_id, item_id, campo, valor_anterior, valor_novo)
    values
      (v_op, v_id, 'marca_id',    to_jsonb(v_atual.marca_id),    v_item->'marca_id'),
      (v_op, v_id, 'tipo_id',     to_jsonb(v_atual.tipo_id),     v_item->'tipo_id'),
      (v_op, v_id, 'preco_venda', to_jsonb(v_atual.preco_venda), v_item->'preco');

    perform public.editar_item_estoque(
      v_id,
      (v_item->>'marca_id')::uuid,
      (v_item->>'tipo_id')::uuid,
      v_atual.tamanho,
      (v_item->>'preco')::numeric
    );
  end loop;

  return v_op;
end $$;

revoke execute on function
  public.aplicar_edicao_cadastro_assistente(jsonb, text, text) from public, anon;
grant execute on function
  public.aplicar_edicao_cadastro_assistente(jsonb, text, text) to authenticated, service_role;
