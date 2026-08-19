-- A venda offline nao pode ser descartada: a peca saiu da loja e o dinheiro
-- entrou. Com `check (saldo >= 0)` na tabela, um retrato desatualizado faria a
-- transacao inteira abortar e a venda sumir.
--
-- A regra sai da tabela e entra na RPC, que a aplica igual no caminho normal e
-- so a dispensa quando o chamador declara p_origem = 'offline'.
alter table public.itens_estoque drop constraint itens_estoque_saldo_check;

drop function if exists public.registrar_venda(jsonb, jsonb);

create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb,
  p_venda_id    uuid        default null,
  p_criado_em   timestamptz default null,
  p_origem      text        default 'online'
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
  if p_origem not in ('online', 'offline') then
    raise exception 'origem invalida: %', p_origem;
  end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;
  if jsonb_array_length(p_pagamentos) = 0 then raise exception 'venda sem forma de pagamento'; end if;

  -- Idempotencia: o celular gera o id, entao reenviar a mesma venda depois de
  -- uma resposta perdida nao pode gravar duas vezes. Devolve o id e sai.
  if p_venda_id is not null then
    perform 1 from vendas where id = p_venda_id;
    if found then return p_venda_id; end if;
  end if;

  insert into vendas (id, usuario_id, criado_em)
  values (
    coalesce(p_venda_id, gen_random_uuid()),
    v_usuario,
    coalesce(p_criado_em, now())   -- a hora da VENDA, nao a do envio
  )
  returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then raise exception 'item de estoque nao encontrado: %', v_item_id; end if;

    -- A regra que era CHECK de tabela. No caminho normal barra igual a antes;
    -- na venda offline deixa passar, porque a venda ja aconteceu de verdade e
    -- saldo negativo e a informacao correta: a contagem esta errada.
    if v_saldo < 0 and p_origem = 'online' then
      raise exception 'estoque insuficiente para o item %', v_item_id;
    end if;

    insert into venda_itens
      (venda_id, item_id, quantidade, preco_unitario, desconto_unitario, custo_unitario)
    values
      (v_venda_id, v_item_id, v_qtd, v_preco, v_desconto, v_custo);

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id, criado_em)
    values
      (v_item_id, 'venda', -v_qtd, v_saldo, v_usuario, v_venda_id, coalesce(p_criado_em, now()));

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

  if v_soma_pag <> v_liquido then
    raise exception 'pagamento nao fecha: soma % para um total de %', v_soma_pag, v_liquido;
  end if;

  update vendas
     set total_bruto = v_bruto, desconto_total = v_desc_tot, total_liquido = v_liquido
   where id = v_venda_id;

  return v_venda_id;
end $$;

revoke execute on function public.registrar_venda(jsonb, jsonb, uuid, timestamptz, text) from public, anon;
grant  execute on function public.registrar_venda(jsonb, jsonb, uuid, timestamptz, text) to authenticated, service_role;

-- Saldo negativo nao e defeito escondido: e o sistema dizendo "va contar a
-- arara". Esta view e o que leva isso para a tela em vez de deixar enterrado.
create or replace view public.vw_estoque_negativo
with (security_invoker = true) as
select
  i.id       as item_id,
  m.nome     as marca,
  t.nome     as tipo,
  i.tamanho,
  i.saldo,
  i.atualizado_em
from public.itens_estoque i
join public.marcas m     on m.id = i.marca_id
join public.tipos_peca t on t.id = i.tipo_id
where i.saldo < 0;

revoke select on public.vw_estoque_negativo from anon;
