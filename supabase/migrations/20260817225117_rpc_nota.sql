-- Importa uma nota inteira em uma transacao. Ou todas as linhas entram, ou
-- nenhuma entra: uma nota importada pela metade e impossivel de reconciliar
-- depois, porque reimportar dobraria o que ja tinha entrado.
create or replace function public.importar_nota(
  p_marca_id  uuid,
  p_linhas    jsonb,
  p_nf_chave  text
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario   uuid := auth.uid();
  v_linha     jsonb;
  v_tipo_id   uuid;
  v_tamanho   text;
  v_qtd       integer;
  v_preco     numeric(10,2);
  v_custo     numeric(10,3);
  v_origem    text;
  v_item_id   uuid;
  v_saldo     integer;
  v_total     integer := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_linhas) = 0 then raise exception 'nota sem linhas'; end if;

  if p_nf_chave is not null and exists (
    select 1 from movimentos_estoque where nf_chave = p_nf_chave
  ) then
    raise exception 'nota ja importada: %', p_nf_chave;
  end if;

  for v_linha in select * from jsonb_array_elements(p_linhas) loop
    v_tipo_id := (v_linha->>'tipo_id')::uuid;
    v_tamanho := nullif(v_linha->>'tamanho', '');
    v_qtd     := (v_linha->>'quantidade')::integer;
    v_preco   := (v_linha->>'preco')::numeric;
    v_custo   := nullif(v_linha->>'custo', '')::numeric;
    v_origem  := v_linha->>'origem';

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_preco <= 0 then raise exception 'preco invalido: %', v_preco; end if;

    -- Acha ou cria a linha de estoque. `is not distinct from` e o que faz um
    -- tamanho NULL casar com outro tamanho NULL; `=` simples nunca casaria.
    select id into v_item_id
      from itens_estoque
     where marca_id = p_marca_id
       and tipo_id = v_tipo_id
       and tamanho is not distinct from v_tamanho
       and preco_venda = v_preco;

    if v_item_id is null then
      insert into itens_estoque (marca_id, tipo_id, tamanho, pendente_tamanho, preco_venda)
      values (p_marca_id, v_tipo_id, v_tamanho, v_tamanho is null, v_preco)
      returning id into v_item_id;
    end if;

    update itens_estoque
       set saldo = saldo + v_qtd,
           custo_medio = case
             when v_custo is null then custo_medio
             when custo_medio is null or saldo = 0 then v_custo
             else round(((custo_medio * saldo) + (v_custo * v_qtd)) / (saldo + v_qtd), 3)
           end,
           atualizado_em = now()
     where id = v_item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave)
    values
      (v_item_id, 'entrada_nf', v_qtd, v_saldo, v_usuario, v_origem, p_nf_chave);

    v_total := v_total + 1;
  end loop;

  return v_total;
end $$;

-- Mesma defesa em profundidade das demais RPCs.
revoke execute on function public.importar_nota(uuid, jsonb, text) from public, anon;
grant  execute on function public.importar_nota(uuid, jsonb, text) to authenticated, service_role;
