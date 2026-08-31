-- Cria o vinculo codigo -> item aprendido no balcao.
--
-- Devolve um resultado discriminado em vez de sobrescrever calado. Um codigo
-- reapontado em silencio e o erro que so aparece na conciliacao do mes: a peca
-- errada sai do estoque toda vez que alguem bipa, e nada na tela denuncia.
-- Quem chama decide o que fazer com o conflito; o banco nao decide sozinho.
create or replace function public.vincular_codigo(
  p_codigo   text,
  p_item_id  uuid
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_atual  record;
begin
  if auth.uid() is null then raise exception 'sem usuario autenticado'; end if;
  if coalesce(trim(p_codigo), '') = '' then raise exception 'codigo vazio'; end if;

  if not exists (select 1 from itens_estoque where id = p_item_id) then
    raise exception 'item inexistente: %', p_item_id;
  end if;

  select codigo, item_id, origem into v_atual
    from codigos_barras where codigo = p_codigo;

  if v_atual.codigo is null then
    insert into codigos_barras (codigo, item_id, origem)
    values (p_codigo, p_item_id, 'aprendido');
    return jsonb_build_object('status', 'criado');
  end if;

  if v_atual.item_id = p_item_id then
    return jsonb_build_object('status', 'ja_existia');
  end if;

  return jsonb_build_object(
    'status', 'conflito',
    'item_id_atual', v_atual.item_id,
    'origem_atual', v_atual.origem
  );
end $$;

-- Mesma defesa em profundidade das demais RPCs.
revoke execute on function public.vincular_codigo(text, uuid) from public, anon;
grant  execute on function public.vincular_codigo(text, uuid) to authenticated, service_role;

-- Reatribuir de proposito, depois que uma pessoa confirmou a troca na tela.
create or replace function public.reatribuir_codigo(
  p_codigo   text,
  p_item_id  uuid
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem usuario autenticado'; end if;

  update codigos_barras
     set item_id = p_item_id, origem = 'aprendido', criado_em = now()
   where codigo = p_codigo;

  if not found then raise exception 'codigo inexistente: %', p_codigo; end if;
end $$;

revoke execute on function public.reatribuir_codigo(text, uuid) from public, anon;
grant  execute on function public.reatribuir_codigo(text, uuid) to authenticated, service_role;
