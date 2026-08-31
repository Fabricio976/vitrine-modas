-- entrada_manual_item, importar_nota e distribuir_tamanhos acham uma linha
-- existente de itens_estoque por marca+tipo+tamanho+preco antes de decidir
-- se criam uma linha nova -- mas nao filtram `ativo = true` nessa busca, e
-- nao reativam a linha se ela estiver inativa. Isso nao tinha como se
-- manifestar antes: nao existia um jeito de deixar uma linha "de verdade"
-- inativa com saldo zerado fora do fluxo de fusao/distribuicao (que so
-- desativa a linha PENDENTE de origem, nao a de destino). A nova
-- excluir_item_estoque muda isso: excluir uma peca (zera saldo, ativo =
-- false) e depois repor exatamente a mesma combinacao reaproveita a linha
-- antiga -- o saldo sobe, mas a linha continua ativo = false e some da
-- listagem (listarEstoque filtra ativo = true), como estoque real
-- invisivel.
--
-- Nao da para so filtrar ativo = true na busca e inserir uma linha nova
-- quando so existir uma inativa: o indice unico itens_estoque_chave_uidx
-- cobre linhas inativas tambem (sem WHERE ativo), entao a insercao bateria
-- em unique_violation contra a linha antiga. A correcao e reativar a linha
-- ao reaproveita-la.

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
  else
    update itens_estoque set ativo = true where id = v_item_id and not ativo;
  end if;

  perform public.dar_entrada(v_item_id, p_quantidade, p_tipo, p_custo);

  return v_item_id;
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
    else
      update itens_estoque set ativo = true where id = v_item_id and not ativo;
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

    -- Vinculo codigo -> item. `on conflict` atualiza porque a nota e a
    -- fonte oficial: se o codigo ja tinha sido aprendido no balcao
    -- apontando para outra peca, a nota corrige.
    insert into codigos_barras (codigo, item_id, origem)
    select valor #>> '{}', v_item_id, 'nota_xml'
      from jsonb_array_elements(coalesce(v_linha->'codigos_barras', '[]'::jsonb)) as valor
    on conflict (codigo) do update
      set item_id = excluded.item_id,
          origem  = excluded.origem;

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
    else
      update itens_estoque set ativo = true where id = v_item_id and not ativo;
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
