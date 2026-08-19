-- A assinatura antiga inseria em vendas.forma_pagamento, coluna que nao existe
-- mais. Ela sai: manter as duas vivas e como a loja acaba com vendas gravadas
-- de dois jeitos diferentes.
drop function if exists public.registrar_venda(jsonb, text);

create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_venda_id   uuid;
  v_usuario    uuid := auth.uid();
  v_item       jsonb;
  v_pag        jsonb;
  v_item_id    uuid;
  v_qtd        integer;
  v_preco      numeric(10,2);
  v_desconto   numeric(10,2);
  v_saldo      integer;
  v_custo      numeric(10,3);
  v_bruto      numeric(10,2) := 0;
  v_desc_tot   numeric(10,2) := 0;
  v_liquido    numeric(10,2);
  v_soma_pag   numeric(10,2) := 0;
  v_n_fiado    integer := 0;
  v_forma      text;
  v_valor      numeric(10,2);
  v_cliente    uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;
  if jsonb_array_length(p_pagamentos) = 0 then raise exception 'venda sem forma de pagamento'; end if;

  insert into vendas (usuario_id) values (v_usuario) returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    -- O CHECK saldo >= 0 aborta a transacao inteira quando falta estoque.
    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then raise exception 'item de estoque nao encontrado: %', v_item_id; end if;

    insert into venda_itens
      (venda_id, item_id, quantidade, preco_unitario, desconto_unitario, custo_unitario)
    values
      (v_venda_id, v_item_id, v_qtd, v_preco, v_desconto, v_custo);

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id)
    values
      (v_item_id, 'venda', -v_qtd, v_saldo, v_usuario, v_venda_id);

    v_bruto    := v_bruto + (v_preco * v_qtd);
    v_desc_tot := v_desc_tot + (v_desconto * v_qtd);
  end loop;

  v_liquido := v_bruto - v_desc_tot;

  for v_pag in select * from jsonb_array_elements(p_pagamentos) loop
    v_forma   := v_pag->>'forma';
    v_valor   := (v_pag->>'valor')::numeric;
    v_cliente := nullif(v_pag->>'cliente_id', '')::uuid;

    if v_valor is null or v_valor <= 0 then
      raise exception 'pagamento com valor invalido: %', v_valor;
    end if;
    if v_forma = 'fiado' then
      if v_cliente is null then raise exception 'fiado sem cliente'; end if;
      v_n_fiado := v_n_fiado + 1;
    elsif v_cliente is not null then
      raise exception 'so o fiado tem cliente';
    end if;

    insert into venda_pagamentos (venda_id, forma, valor, cliente_id)
    values (v_venda_id, v_forma, v_valor, v_cliente);

    v_soma_pag := v_soma_pag + v_valor;
  end loop;

  if v_n_fiado > 1 then raise exception 'uma venda so pode ter um fiado'; end if;

  -- A comparacao e entre numeric, nao float: numeric(10,2) = numeric(10,2) e exato.
  if v_soma_pag <> v_liquido then
    raise exception 'pagamento nao fecha: soma % para um total de %', v_soma_pag, v_liquido;
  end if;

  update vendas
     set total_bruto = v_bruto, desconto_total = v_desc_tot, total_liquido = v_liquido
   where id = v_venda_id;

  return v_venda_id;
end $$;

revoke execute on function public.registrar_venda(jsonb, jsonb) from public, anon;
grant  execute on function public.registrar_venda(jsonb, jsonb) to authenticated, service_role;


-- O cliente volta e paga parte do que deve. Isto NAO e uma venda: a receita
-- ja foi reconhecida no dia em que a peca saiu da loja. Registrar como venda
-- contaria a mesma mercadoria duas vezes no faturamento do mes.
create or replace function public.receber_pagamento_fiado(
  p_cliente_id  uuid,
  p_valor       numeric,
  p_forma       text,
  p_observacao  text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_devido   numeric(10,2);
  v_pago     numeric(10,2);
  v_saldo    numeric(10,2);
  v_id       uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'valor invalido: %', p_valor; end if;
  if p_forma not in ('pix', 'dinheiro', 'cartao') then
    raise exception 'forma invalida para abater fiado: %', p_forma;
  end if;

  -- `for update` na linha do cliente: dois recebimentos simultaneos nao podem
  -- ambos ler o mesmo saldo e ambos passarem na checagem.
  perform 1 from clientes where id = p_cliente_id for update;
  if not found then raise exception 'cliente nao encontrado: %', p_cliente_id; end if;

  select coalesce(sum(vp.valor), 0) into v_devido
    from venda_pagamentos vp
    join vendas v on v.id = vp.venda_id
   where vp.cliente_id = p_cliente_id
     and vp.forma = 'fiado'
     and v.status = 'concluida';

  select coalesce(sum(valor), 0) into v_pago
    from pagamentos_fiado where cliente_id = p_cliente_id;

  v_saldo := v_devido - v_pago;

  if p_valor > v_saldo then
    raise exception 'pagamento de % maior que a divida de %', p_valor, v_saldo;
  end if;

  insert into pagamentos_fiado (cliente_id, valor, forma, observacao, usuario_id)
  values (p_cliente_id, p_valor, p_forma, nullif(trim(coalesce(p_observacao, '')), ''), v_usuario)
  returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) from public, anon;
grant  execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) to authenticated, service_role;
