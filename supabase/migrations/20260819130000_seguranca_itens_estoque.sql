-- RLS de itens_estoque hoje e "autenticado_tudo": qualquer sessao logada
-- consegue fazer UPDATE/INSERT/DELETE direto na tabela via API REST do
-- Supabase (ex.: devtools do navegador), sem passar pelas RPCs que aplicam
-- as regras de negocio (saldo nao pode ficar negativo no caminho online,
-- ledger em movimentos_estoque tem que bater com o saldo, etc.). Nenhum
-- caminho do app faz isso hoje, mas a porta esta aberta.
--
-- A correcao troca as funcoes de escrita de `security invoker` para
-- `security definer` (rodam com os privilegios de quem as criou, nao do
-- chamador) e restringe itens_estoque a leitura para `authenticated`. A
-- unica forma de mudar saldo, custo ou criar uma linha passa a ser uma
-- destas funcoes; cada uma ja valida auth.uid() por conta propria, e o
-- REVOKE/GRANT de EXECUTE continua sendo a defesa contra chamador anonimo.
--
-- Fora do escopo desta migration, de proposito: marcas, tipos_peca e
-- clientes continuam com "autenticado_tudo" (cadastro de baixo risco
-- financeiro, ja tinham insert/update direto do client antes desta troca).

-- entrada_manual_item substitui o INSERT direto que `entradaManual`
-- (src/actions/estoque.ts) fazia para criar uma linha de estoque nova antes
-- de dar entrada -- unico lugar do app que escrevia em itens_estoque fora de
-- uma RPC.
create or replace function public.entrada_manual_item(
  p_marca_id    uuid,
  p_tipo_id     uuid,
  p_tamanho     text,
  p_preco       numeric,
  p_quantidade  integer,
  p_custo       numeric default null,
  p_tipo        text    default 'entrada_manual'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_item_id  uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_quantidade <= 0 then raise exception 'quantidade deve ser positiva'; end if;
  if p_preco <= 0 then raise exception 'preco invalido'; end if;
  if p_tipo not in ('inventario_inicial', 'entrada_manual') then
    raise exception 'tipo de entrada invalido: %', p_tipo;
  end if;

  select id into v_item_id
    from itens_estoque
   where marca_id = p_marca_id
     and tipo_id = p_tipo_id
     and tamanho is not distinct from p_tamanho
     and preco_venda = p_preco;

  if v_item_id is null then
    insert into itens_estoque (marca_id, tipo_id, tamanho, pendente_tamanho, preco_venda)
    values (p_marca_id, p_tipo_id, p_tamanho, p_tamanho is null, p_preco)
    returning id into v_item_id;
  end if;

  perform public.dar_entrada(v_item_id, p_quantidade, p_tipo, p_custo);

  return v_item_id;
end $$;

revoke execute on function
  public.entrada_manual_item(uuid, uuid, text, numeric, integer, numeric, text)
from public, anon;
grant execute on function
  public.entrada_manual_item(uuid, uuid, text, numeric, integer, numeric, text)
to authenticated, service_role;

-- As demais funcoes mantem corpo e assinatura identicos as ultimas versoes
-- ja publicadas (rpc.sql, venda_offline.sql, fusoes.sql, rpc_nota.sql,
-- distribuir_tamanhos_atomico.sql, corrige_fusao_custo_null.sql) -- so
-- `security invoker` vira `security definer`.

create or replace function public.dar_entrada(
  p_item_id           uuid,
  p_quantidade        integer,
  p_tipo              text,
  p_custo_unitario    numeric default null,
  p_descricao_origem  text default null,
  p_nf_chave          text default null
) returns integer
language plpgsql security definer set search_path = public as $$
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

  update itens_estoque
     set saldo = saldo + p_quantidade,
         custo_medio = public.calcular_custo_medio(custo_medio, saldo, p_custo_unitario, p_quantidade),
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
language plpgsql security definer set search_path = public as $$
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

create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb,
  p_venda_id    uuid        default null,
  p_criado_em   timestamptz default null,
  p_origem      text        default 'online'
) returns uuid
language plpgsql security definer set search_path = public as $$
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

  if p_venda_id is not null then
    perform 1 from vendas where id = p_venda_id;
    if found then return p_venda_id; end if;
  end if;

  insert into vendas (id, usuario_id, criado_em)
  values (
    coalesce(p_venda_id, gen_random_uuid()),
    v_usuario,
    coalesce(p_criado_em, now())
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

create or replace function public.estornar_venda(p_venda_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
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

    delete from itens_estoque where id = any(v_grupo.ids) and id <> v_manter;

    update itens_estoque
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now()
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;

create or replace function public.fundir_marcas(p_origem uuid, p_destino uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare v_movidos integer;
begin
  if p_origem = p_destino then raise exception 'origem e destino iguais'; end if;

  update itens_estoque set marca_id = p_destino where marca_id = p_origem;
  get diagnostics v_movidos = row_count;

  perform public.fundir_itens_duplicados();
  delete from marcas where id = p_origem;

  return v_movidos;
end $$;

create or replace function public.fundir_tipos(p_origem uuid, p_destino uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare v_movidos integer;
begin
  if p_origem = p_destino then raise exception 'origem e destino iguais'; end if;

  update tipos_peca d
     set aliases = (
       select array_agg(distinct a)
         from unnest(d.aliases || o.aliases || array[public.normalizar(o.nome)]) a
     )
    from tipos_peca o
   where d.id = p_destino and o.id = p_origem;

  update itens_estoque set tipo_id = p_destino where tipo_id = p_origem;
  get diagnostics v_movidos = row_count;

  perform public.fundir_itens_duplicados();
  delete from tipos_peca where id = p_origem;

  return v_movidos;
end $$;

create or replace function public.importar_nota(
  p_marca_id  uuid,
  p_linhas    jsonb,
  p_nf_chave  text
) returns integer
language plpgsql security definer set search_path = public as $$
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
           custo_medio = public.calcular_custo_medio(custo_medio, saldo, v_custo, v_qtd),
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

  return v_total;
end $$;

-- itens_estoque passa a ser so-leitura para `authenticated`: toda escrita
-- (saldo, custo, criar linha) sai exclusivamente pelas funcoes acima.
drop policy if exists "autenticado_tudo" on public.itens_estoque;
create policy "autenticado_le" on public.itens_estoque for select to authenticated using (true);
