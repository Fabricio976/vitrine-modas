-- Toda mudanca de saldo mora em uma destas funcoes. Elas sao as unicas
-- escritoras de movimentos_estoque, e e isso que torna impossivel o ledger e o
-- saldo discordarem: ou os dois acontecem, ou nenhum acontece.
--
-- `security invoker` e deliberado: as funcoes precisam rodar como o funcionario
-- logado, para que auth.uid() seja real e a RLS continue valendo.
-- `security definer` deixaria um chamador nao autenticado mover estoque.

create or replace function public.dar_entrada(
  p_item_id           uuid,
  p_quantidade        integer,
  p_tipo              text,
  p_custo_unitario    numeric default null,
  p_descricao_origem  text default null,
  p_nf_chave          text default null
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_saldo   integer;
  v_usuario uuid := auth.uid();
begin
  if v_usuario is null then
    raise exception 'sem usuario autenticado';
  end if;

  if p_quantidade <= 0 then
    raise exception 'quantidade deve ser positiva, recebido %', p_quantidade;
  end if;

  if p_tipo not in ('inventario_inicial', 'entrada_nf', 'entrada_manual') then
    raise exception 'tipo de entrada invalido: %', p_tipo;
  end if;

  -- Custo medio ponderado. Na lista SET de um UPDATE, referencias a colunas sao
  -- os valores ANTES da atualizacao, entao `saldo` aqui e o saldo anterior.
  update itens_estoque
     set saldo = saldo + p_quantidade,
         custo_medio = case
           when p_custo_unitario is null then custo_medio
           when custo_medio is null or saldo = 0 then p_custo_unitario
           else round(((custo_medio * saldo) + (p_custo_unitario * p_quantidade))
                      / (saldo + p_quantidade), 3)
         end,
         atualizado_em = now()
   where id = p_item_id
   returning saldo into v_saldo;

  if v_saldo is null then
    raise exception 'item de estoque nao encontrado: %', p_item_id;
  end if;

  insert into movimentos_estoque
    (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave)
  values
    (p_item_id, p_tipo, p_quantidade, v_saldo, v_usuario, p_descricao_origem, p_nf_chave);

  return v_saldo;
end $$;


create or replace function public.ajustar_saldo(
  p_item_id     uuid,
  p_novo_saldo  integer,
  p_motivo      text
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_saldo_atual integer;
  v_delta       integer;
  v_usuario     uuid := auth.uid();
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_novo_saldo < 0 then raise exception 'saldo nao pode ser negativo'; end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'motivo do ajuste e obrigatorio';
  end if;

  select saldo into v_saldo_atual from itens_estoque where id = p_item_id for update;
  if v_saldo_atual is null then
    raise exception 'item de estoque nao encontrado: %', p_item_id;
  end if;

  v_delta := p_novo_saldo - v_saldo_atual;
  if v_delta = 0 then return v_saldo_atual; end if;

  update itens_estoque set saldo = p_novo_saldo, atualizado_em = now() where id = p_item_id;

  insert into movimentos_estoque
    (item_id, tipo, quantidade, saldo_apos, usuario_id, motivo)
  values
    (p_item_id, 'ajuste', v_delta, p_novo_saldo, v_usuario, p_motivo);

  return p_novo_saldo;
end $$;


-- p_itens: [{"item_id": uuid, "quantidade": int, "preco_unitario": num, "desconto_unitario": num}]
create or replace function public.registrar_venda(
  p_itens            jsonb,
  p_forma_pagamento  text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_venda_id  uuid;
  v_usuario   uuid := auth.uid();
  v_item      jsonb;
  v_item_id   uuid;
  v_qtd       integer;
  v_preco     numeric(10,2);
  v_desconto  numeric(10,2);
  v_saldo     integer;
  v_custo     numeric(10,3);
  v_bruto     numeric(10,2) := 0;
  v_desc_tot  numeric(10,2) := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;

  insert into vendas (usuario_id, forma_pagamento)
  values (v_usuario, p_forma_pagamento)
  returning id into v_venda_id;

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

    if v_saldo is null then
      raise exception 'item de estoque nao encontrado: %', v_item_id;
    end if;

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

  update vendas
     set total_bruto = v_bruto,
         desconto_total = v_desc_tot,
         total_liquido = v_bruto - v_desc_tot
   where id = v_venda_id;

  return v_venda_id;
end $$;


create or replace function public.estornar_venda(p_venda_id uuid)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario uuid := auth.uid();
  v_status  text;
  v_linha   record;
  v_saldo   integer;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;

  select status into v_status from vendas where id = p_venda_id for update;
  if v_status is null then raise exception 'venda nao encontrada: %', p_venda_id; end if;
  if v_status = 'estornada' then raise exception 'venda ja estornada'; end if;

  for v_linha in select item_id, quantidade from venda_itens where venda_id = p_venda_id loop
    update itens_estoque
       set saldo = saldo + v_linha.quantidade, atualizado_em = now()
     where id = v_linha.item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id)
    values
      (v_linha.item_id, 'estorno', v_linha.quantidade, v_saldo, v_usuario, p_venda_id);
  end loop;

  update vendas
     set status = 'estornada', estornada_em = now(), estornada_por = v_usuario
   where id = p_venda_id;
end $$;


-- Defesa em profundidade: as funcoes ja recusam auth.uid() nulo, mas nao ha
-- motivo para o role anonimo sequer conseguir invoca-las.
revoke execute on function
  public.dar_entrada(uuid, integer, text, numeric, text, text),
  public.ajustar_saldo(uuid, integer, text),
  public.registrar_venda(jsonb, text),
  public.estornar_venda(uuid)
from public, anon;

grant execute on function
  public.dar_entrada(uuid, integer, text, numeric, text, text),
  public.ajustar_saldo(uuid, integer, text),
  public.registrar_venda(jsonb, text),
  public.estornar_venda(uuid)
to authenticated, service_role;