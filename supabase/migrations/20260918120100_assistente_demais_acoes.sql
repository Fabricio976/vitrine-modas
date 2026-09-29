-- Demais ações de escrita do assistente.
--
-- Nenhuma lógica de estoque nova aqui: cada função é a transação + o log em
-- volta de uma RPC que já existe. O log é o que torna o desfazer possível, e
-- o `*_visto` é o que impede a aplicação de passar por cima de uma venda ou
-- edição ocorrida enquanto a pessoa lia a proposta na tela.

-- Saldo. Delega para ajustar_saldos, que é o que a tela de estoque já usa —
-- inclusive na regra de que saldo 0 tira a peça do cadastro. O assistente não
-- pode divergir disso. ajustar_saldos lê só item_id e novo_saldo de cada
-- elemento, então o saldo_visto viaja junto sem atrapalhar.
create or replace function public.aplicar_ajuste_saldo_assistente(
  p_itens jsonb, p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_item    jsonb;
  v_id      uuid;
  v_saldo   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'nenhum item informado'; end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'operacao acima do teto de 50 itens';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, p_pedido, 'ajustar_saldo', p_resumo)
  returning id into v_op;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_id := (v_item->>'item_id')::uuid;

    select saldo into v_saldo from itens_estoque
     where id = v_id and ativo = true for update;
    if not found then raise exception 'peca nao encontrada ou inativa: %', v_id; end if;

    if v_saldo <> (v_item->>'saldo_visto')::integer then
      raise exception 'a peca % mudou desde a proposta', v_id;
    end if;

    insert into operacoes_assistente_itens
      (operacao_id, item_id, campo, valor_anterior, valor_novo)
    values (v_op, v_id, 'saldo', to_jsonb(v_saldo), v_item->'novo_saldo');
  end loop;

  perform public.ajustar_saldos(p_itens, 'Ajuste pelo assistente');

  return v_op;
end $$;

revoke execute on function
  public.aplicar_ajuste_saldo_assistente(jsonb, text, text) from public, anon;
grant execute on function
  public.aplicar_ajuste_saldo_assistente(jsonb, text, text) to authenticated, service_role;


-- Exclusão. Soft delete: excluir_peca zera o saldo pela rota normal (ledger em
-- movimentos_estoque) e marca ativo = false. Guardar o saldo anterior é o que
-- permite repor a peça exatamente como estava.
create or replace function public.aplicar_exclusao_assistente(
  p_item_ids uuid[], p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_id      uuid;
  v_saldo   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if array_length(p_item_ids, 1) is null then raise exception 'nenhum item informado'; end if;
  if array_length(p_item_ids, 1) > 50 then
    raise exception 'operacao acima do teto de 50 itens';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, p_pedido, 'excluir', p_resumo)
  returning id into v_op;

  foreach v_id in array p_item_ids loop
    select saldo into v_saldo from itens_estoque
     where id = v_id and ativo = true for update;
    if not found then raise exception 'peca nao encontrada ou inativa: %', v_id; end if;

    insert into operacoes_assistente_itens
      (operacao_id, item_id, campo, valor_anterior, valor_novo)
    values
      (v_op, v_id, 'saldo', to_jsonb(v_saldo), to_jsonb(0)),
      (v_op, v_id, 'ativo', to_jsonb(true),    to_jsonb(false));
  end loop;

  perform public.excluir_peca(p_item_ids);

  return v_op;
end $$;

revoke execute on function
  public.aplicar_exclusao_assistente(uuid[], text, text) from public, anon;
grant execute on function
  public.aplicar_exclusao_assistente(uuid[], text, text) to authenticated, service_role;


-- Entrada de peça nova. O log guarda o id criado, que é o que o desfazer
-- precisa para excluir exatamente o que entrou.
create or replace function public.aplicar_entrada_assistente(
  p_itens jsonb, p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_item    jsonb;
  v_novo    uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'nenhum item informado'; end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'operacao acima do teto de 50 itens';
  end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo)
  values (v_usuario, p_pedido, 'criar', p_resumo)
  returning id into v_op;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_novo := public.entrada_manual_item(
      (v_item->>'marca_id')::uuid,
      (v_item->>'tipo_id')::uuid,
      v_item->>'tamanho',
      (v_item->>'preco')::numeric,
      (v_item->>'quantidade')::integer,
      nullif(v_item->>'custo', '')::numeric,
      'entrada_manual'
    );

    insert into operacoes_assistente_itens
      (operacao_id, item_id, campo, valor_anterior, valor_novo)
    values (v_op, v_novo, 'criado', null, to_jsonb(v_novo));
  end loop;

  return v_op;
end $$;

revoke execute on function
  public.aplicar_entrada_assistente(jsonb, text, text) from public, anon;
grant execute on function
  public.aplicar_entrada_assistente(jsonb, text, text) to authenticated, service_role;


-- Distribuição de grade sortida. NÃO reversível: a linha pendente baixou e
-- virou N linhas de tamanho; recompor daria saldo errado, então é melhor
-- recusar o desfazer do que prometer um que mente.
create or replace function public.aplicar_distribuicao_assistente(
  p_item_id uuid, p_distribuicao jsonb, p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_saldo   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;

  select saldo into v_saldo from itens_estoque
   where id = p_item_id and ativo = true for update;
  if not found then raise exception 'peca nao encontrada ou inativa: %', p_item_id; end if;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo, reversivel)
  values (v_usuario, p_pedido, 'distribuir', p_resumo, false)
  returning id into v_op;

  insert into operacoes_assistente_itens
    (operacao_id, item_id, campo, valor_anterior, valor_novo)
  values (v_op, p_item_id, 'distribuicao', to_jsonb(v_saldo), p_distribuicao);

  perform public.distribuir_tamanhos(p_item_id, p_distribuicao);

  return v_op;
end $$;

revoke execute on function
  public.aplicar_distribuicao_assistente(uuid, jsonb, text, text) from public, anon;
grant execute on function
  public.aplicar_distribuicao_assistente(uuid, jsonb, text, text) to authenticated, service_role;


-- Fusão de marca ou tipo duplicado. NÃO reversível: as peças da origem já
-- foram realocadas e a origem apagada. O log guarda quais peças mudaram de
-- mãos, para consulta — não para desfazer.
create or replace function public.aplicar_fusao_assistente(
  p_alvo text, p_origem uuid, p_destino uuid, p_pedido text, p_resumo text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_op      uuid;
  v_campo   text;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_alvo not in ('marca', 'tipo') then
    raise exception 'alvo de fusao invalido: %', p_alvo;
  end if;

  v_campo := case p_alvo when 'marca' then 'marca_id' else 'tipo_id' end;

  insert into operacoes_assistente (usuario_id, pedido, acao, resumo, reversivel)
  values (v_usuario, p_pedido, 'fundir', p_resumo, false)
  returning id into v_op;

  insert into operacoes_assistente_itens
    (operacao_id, item_id, campo, valor_anterior, valor_novo)
  select v_op, id, v_campo, to_jsonb(p_origem), to_jsonb(p_destino)
    from itens_estoque
   where (p_alvo = 'marca' and marca_id = p_origem)
      or (p_alvo = 'tipo'  and tipo_id  = p_origem);

  if p_alvo = 'marca' then
    perform public.fundir_marcas(p_origem, p_destino);
  else
    perform public.fundir_tipos(p_origem, p_destino);
  end if;

  return v_op;
end $$;

revoke execute on function
  public.aplicar_fusao_assistente(text, uuid, uuid, text, text) from public, anon;
grant execute on function
  public.aplicar_fusao_assistente(text, uuid, uuid, text, text) to authenticated, service_role;
