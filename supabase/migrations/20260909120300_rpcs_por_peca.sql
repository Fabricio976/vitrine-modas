-- A tela passou a ser da PEÇA (marca+tipo+preço), não de um tamanho. Uma
-- correção de contagem de arara mexe em N tamanhos de uma vez, e a regra do
-- projeto é que saldo nunca muda em várias chamadas soltas do client: uma
-- queda de rede no meio deixaria metade da arara corrigida. Daí estas três
-- funções — elas não têm lógica nova, só a transação em volta das que já
-- existem.

create or replace function public.ajustar_saldos(p_ajustes jsonb, p_motivo text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_ajuste  jsonb;
  v_item_id uuid;
  v_novo    integer;
  v_total   integer := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_ajustes) = 0 then raise exception 'nenhum ajuste informado'; end if;

  for v_ajuste in select * from jsonb_array_elements(p_ajustes) loop
    v_item_id := (v_ajuste->>'item_id')::uuid;
    v_novo    := (v_ajuste->>'novo_saldo')::integer;

    if v_item_id is null then raise exception 'ajuste sem item_id'; end if;
    if v_novo is null or v_novo < 0 then
      raise exception 'saldo invalido para o item %: %', v_item_id, v_novo;
    end if;

    if v_novo = 0 then
      -- Contar zero P na arara quer dizer que não há P: a linha sai do
      -- cadastro em vez de ficar zerada e invisível. Repor traz a mesma linha
      -- de volta -- entrada_manual_item e importar_nota reativam a existente
      -- (20260829140000_reativar_item_ao_reabastecer.sql), sem duplicar.
      perform public.excluir_item_estoque(v_item_id);
    else
      perform public.ajustar_saldo(v_item_id, v_novo, p_motivo);
    end if;

    v_total := v_total + 1;
  end loop;

  return v_total;
end $$;

revoke execute on function public.ajustar_saldos(jsonb, text) from public, anon;
grant execute on function public.ajustar_saldos(jsonb, text) to authenticated, service_role;

-- Preço faz parte do que agrupa a peça na tela, então mudar tamanho a tamanho
-- partiria a peça em duas linhas no meio da edição. Cada linha ainda pode
-- colidir com uma peça que já exista naquele tamanho, e editar_item_estoque
-- já sabe fundir desde 20260909120200.
create or replace function public.editar_peca(
  p_item_ids  uuid[],
  p_marca_id  uuid,
  p_tipo_id   uuid,
  p_preco     numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_item    record;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_preco <= 0 then raise exception 'preco invalido'; end if;
  if array_length(p_item_ids, 1) is null then raise exception 'nenhuma peca informada'; end if;

  for v_item in
    select id, tamanho from itens_estoque where id = any(p_item_ids)
  loop
    perform public.editar_item_estoque(
      v_item.id, p_marca_id, p_tipo_id, v_item.tamanho, p_preco
    );
  end loop;
end $$;

revoke execute on function public.editar_peca(uuid[], uuid, uuid, numeric) from public, anon;
grant execute on function public.editar_peca(uuid[], uuid, uuid, numeric) to authenticated, service_role;

-- Excluir a peça é excluir todos os tamanhos dela. excluir_item_estoque zera
-- o saldo antes de desativar, então N chamadas soltas do client poderiam
-- deixar a peça metade excluída.
create or replace function public.excluir_peca(p_item_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_id      uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if array_length(p_item_ids, 1) is null then raise exception 'nenhuma peca informada'; end if;

  foreach v_id in array p_item_ids loop
    perform public.excluir_item_estoque(v_id);
  end loop;
end $$;

revoke execute on function public.excluir_peca(uuid[]) from public, anon;
grant execute on function public.excluir_peca(uuid[]) to authenticated, service_role;
