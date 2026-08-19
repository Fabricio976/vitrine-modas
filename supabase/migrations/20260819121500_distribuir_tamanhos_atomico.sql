-- calcular_custo_medio: a formula de media ponderada estava duplicada
-- literalmente em dar_entrada e importar_nota, arriscando as duas divergirem
-- se uma fosse corrigida e a outra esquecida. Vira funcao unica, chamada
-- pelas duas.
create or replace function public.calcular_custo_medio(
  p_custo_atual  numeric,
  p_saldo_atual  integer,
  p_custo_novo   numeric,
  p_qtd_nova     integer
) returns numeric
language sql immutable as $$
  select case
    when p_custo_novo is null then p_custo_atual
    when p_custo_atual is null or p_saldo_atual = 0 then p_custo_novo
    else round(((p_custo_atual * p_saldo_atual) + (p_custo_novo * p_qtd_nova))
               / (p_saldo_atual + p_qtd_nova), 3)
  end
$$;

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

  -- Na lista SET de um UPDATE, referencias a colunas sao os valores ANTES da
  -- atualizacao, entao `saldo` e `custo_medio` aqui sao os valores anteriores.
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

-- distribuir_tamanhos: distribuirTamanhos (src/actions/estoque.ts) fazia uma
-- chamada de RPC por tamanho mais um ajuste final de saldo, sem transacao
-- em volta -- uma falha no meio deixava tamanhos ja commitados e a linha
-- pendente sem baixar, e um retry duplicava o que ja tinha entrado. Agora e
-- uma unica funcao, uma unica transacao: ou tudo entra e a pendente baixa,
-- ou nada muda.
create or replace function public.distribuir_tamanhos(
  p_item_pendente_id  uuid,
  p_distribuicao      jsonb  -- [{"tamanho": text, "quantidade": int}]
) returns integer
language plpgsql security invoker set search_path = public as $$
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

revoke execute on function public.calcular_custo_medio(numeric, integer, numeric, integer) from public, anon;
revoke execute on function public.distribuir_tamanhos(uuid, jsonb) from public, anon;
grant  execute on function public.distribuir_tamanhos(uuid, jsonb) to authenticated, service_role;
