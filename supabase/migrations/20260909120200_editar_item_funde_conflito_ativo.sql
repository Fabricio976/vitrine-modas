-- O bug: a checagem de conflito em editar_item_estoque termina em
-- `and not ativo`, então a função só absorve uma linha JÁ excluída. Quando a
-- linha que ocupa a combinação alvo está viva, o UPDATE esbarra em
-- itens_estoque_chave_uidx, o Postgres levanta 23505 e a tela vira beco sem
-- saída: mudar o preço de um tamanho é impossível sempre que outra peça já
-- estiver naquele preço. Correção: fundir também quando a linha conflitante
-- está ativa — duas linhas com a mesma marca, tipo, tamanho e preço SÃO a
-- mesma peça pela definição de identidade do app, então o certo é fundir,
-- nunca recusar.
create or replace function public.editar_item_estoque(
  p_item_id   uuid,
  p_marca_id  uuid,
  p_tipo_id   uuid,
  p_tamanho   text,
  p_preco     numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario        uuid := auth.uid();
  v_linhas         integer;
  v_conflito       uuid;
  v_saldo_conflito integer;
  v_custo_fundido  numeric(10,3);
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_preco <= 0 then raise exception 'preco invalido'; end if;

  -- Sem `and not ativo`: a linha que ocupa a combinação pode estar viva, e é
  -- justamente esse o caso que travava o usuário. Duas linhas com a mesma
  -- marca, tipo, tamanho e preço SÃO a mesma peça pela definição de
  -- identidade do app, então o certo é fundir, nunca recusar.
  select id into v_conflito
    from itens_estoque
   where marca_id = p_marca_id
     and tipo_id = p_tipo_id
     and tamanho is not distinct from p_tamanho
     and preco_venda = p_preco
     and id <> p_item_id;

  if v_conflito is not null then
    -- Saldo e custo da linha absorvida entram na que fica. Linha já excluída
    -- tem saldo zero (excluir_item_estoque zera antes de desativar), então
    -- para ela isto degenera exatamente no comportamento de antes.
    select saldo,
           case when (select saldo from itens_estoque where id = p_item_id)
                     + saldo > 0
                then round((
                       coalesce((select custo_medio * saldo from itens_estoque where id = p_item_id), 0)
                       + coalesce(custo_medio * saldo, 0)
                     ) / nullif((select saldo from itens_estoque where id = p_item_id) + saldo, 0), 3)
                else null end
      into v_saldo_conflito, v_custo_fundido
      from itens_estoque where id = v_conflito;

    update movimentos_estoque set item_id = p_item_id where item_id = v_conflito;
    update venda_itens        set item_id = p_item_id where item_id = v_conflito;
    update codigos_barras     set item_id = p_item_id where item_id = v_conflito;

    insert into codigos_identificacao (item_id, codigo)
      select p_item_id, codigo from codigos_identificacao where item_id = v_conflito
      on conflict do nothing;
    delete from codigos_identificacao where item_id = v_conflito;

    delete from itens_estoque where id = v_conflito;

    update itens_estoque
       set saldo = saldo + v_saldo_conflito,
           custo_medio = coalesce(v_custo_fundido, custo_medio)
     where id = p_item_id;
  end if;

  update itens_estoque
     set marca_id = p_marca_id,
         tipo_id = p_tipo_id,
         tamanho = p_tamanho,
         pendente_tamanho = (p_tamanho is null),
         preco_venda = p_preco,
         atualizado_em = now()
   where id = p_item_id;

  get diagnostics v_linhas = row_count;
  if v_linhas = 0 then raise exception 'item de estoque nao encontrado: %', p_item_id; end if;
end $$;
