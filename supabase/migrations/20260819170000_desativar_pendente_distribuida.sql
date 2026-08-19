-- distribuir_tamanhos zerava o saldo da linha pendente original mas nunca a
-- desativava: ela continuava aparecendo em listarEstoque (que usa
-- incluirZerados: true na tela de Estoque) como "Boné Maresia sem tamanho",
-- saldo 0, mesmo depois de toda a grade ja ter sido distribuida por tamanho.
-- Ela some das listagens (ativo = false) mas continua no banco — o historico
-- em movimentos_estoque nao depende de ativo, so a listagem do dia a dia.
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
