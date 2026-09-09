-- fundir_itens_duplicados deleta a linha absorvida. Com uma FK agora
-- apontando para itens_estoque, esse delete passa a violar a constraint e a
-- fusão de duplicatas quebra de vez -- a mesma armadilha que codigos_barras
-- já causou neste projeto. distribuir_tamanhos desativa a linha pendente, o
-- que deixaria os códigos dela presos; uma linha de "grade sortida" carrega o
-- cProd inteiro (Task 1, regra 3) e esse código é do modelo, válido para
-- todo tamanho em que ele é dividido.

create or replace function public.fundir_itens_duplicados()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_grupo    record;
  v_manter   uuid;
  v_saldo    integer;
  v_custo    numeric(10,3);
  v_fundidos integer := 0;
begin
  for v_grupo in
    select marca_id, tipo_id, tamanho, preco_venda, array_agg(id order by criado_em) as ids
      from itens_estoque
     group by marca_id, tipo_id, tamanho, preco_venda
    having count(*) > 1
  loop
    v_manter := v_grupo.ids[1];

    select sum(saldo),
           case when sum(saldo) filter (where custo_medio is not null) > 0
                then round(
                  sum(custo_medio * saldo) filter (where custo_medio is not null)
                  / sum(saldo) filter (where custo_medio is not null), 3)
                else max(custo_medio) end
      into v_saldo, v_custo
      from itens_estoque where id = any(v_grupo.ids);

    update movimentos_estoque set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;
    update venda_itens set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;
    update codigos_barras set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;

    -- A PK aqui é o par (item, código), então reatribuir por update pode
    -- colidir quando as duas linhas já têm o mesmo código: copia o que falta
    -- e apaga o resto.
    insert into codigos_identificacao (item_id, codigo)
      select v_manter, codigo from codigos_identificacao
       where item_id = any(v_grupo.ids) and item_id <> v_manter
      on conflict do nothing;
    delete from codigos_identificacao
     where item_id = any(v_grupo.ids) and item_id <> v_manter;

    delete from itens_estoque where id = any(v_grupo.ids) and id <> v_manter;

    update itens_estoque
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now(), ativo = true
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;

create or replace function public.distribuir_tamanhos(
  p_item_pendente_id  uuid,
  p_distribuicao      jsonb
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_usuario    uuid := auth.uid();
  v_pendente   record;
  v_linha      jsonb;
  v_tamanho    text;
  v_qtd        integer;
  v_total      integer := 0;
  v_item_id    uuid;
  v_saldo      integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_distribuicao) = 0 then raise exception 'distribuicao vazia'; end if;

  select marca_id, tipo_id, preco_venda, custo_medio, saldo
    into v_pendente
    from itens_estoque
   where id = p_item_pendente_id
   for update;

  if v_pendente is null then
    raise exception 'item pendente nao encontrado: %', p_item_pendente_id;
  end if;

  for v_linha in select * from jsonb_array_elements(p_distribuicao) loop
    v_tamanho := nullif(v_linha->>'tamanho', '');
    v_qtd     := (v_linha->>'quantidade')::integer;
    if v_qtd is null or v_qtd <= 0 then continue; end if;

    v_total := v_total + v_qtd;

    select id into v_item_id
      from itens_estoque
     where marca_id = v_pendente.marca_id
       and tipo_id = v_pendente.tipo_id
       and tamanho is not distinct from v_tamanho
       and preco_venda = v_pendente.preco_venda;

    if v_item_id is null then
      insert into itens_estoque (marca_id, tipo_id, tamanho, pendente_tamanho, preco_venda)
      values (v_pendente.marca_id, v_pendente.tipo_id, v_tamanho, v_tamanho is null, v_pendente.preco_venda)
      returning id into v_item_id;
    end if;

    update itens_estoque
       set saldo = saldo + v_qtd,
           custo_medio = public.calcular_custo_medio(custo_medio, saldo, v_pendente.custo_medio, v_qtd),
           atualizado_em = now()
     where id = v_item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem)
    values
      (v_item_id, 'entrada_manual', v_qtd, v_saldo, v_usuario, 'Distribuição de grade sortida por tamanho');

    -- O código da linha pendente é o do modelo (a descrição não trazia
    -- tamanho, então nada foi cortado dele) e vale para todo tamanho que sai
    -- dela. Sem copiar aqui, ele ficaria preso na linha pendente que esta
    -- função desativa logo abaixo.
    insert into codigos_identificacao (item_id, codigo)
      select v_item_id, codigo from codigos_identificacao
       where item_id = p_item_pendente_id
    on conflict do nothing;
  end loop;

  if v_total = 0 then raise exception 'informe ao menos uma peca'; end if;
  if v_total > v_pendente.saldo then
    raise exception 'so ha % pecas para distribuir', v_pendente.saldo;
  end if;

  perform public.ajustar_saldo(
    p_item_pendente_id,
    v_pendente.saldo - v_total,
    'Distribuição de grade sortida por tamanho'
  );

  -- So desativa quando a distribuicao consumiu tudo: sobrando saldo na
  -- pendente (distribuicao parcial), ela continua ativa e visivel.
  if v_pendente.saldo - v_total = 0 then
    update itens_estoque set ativo = false where id = p_item_pendente_id;
  end if;

  return v_total;
end $$;
