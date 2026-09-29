-- Absorver uma peça é reapontar para a sobrevivente tudo que a referencia. A
-- lista vivia copiada em fundir_itens_duplicados e editar_item_estoque, e as
-- duas cópias esqueceram o log do assistente (FK sem cascade): fundir ou editar
-- uma peça que o assistente já tinha tocado estourava a FK.
--
-- Saldo e custo ficam em quem chama: as duas fórmulas de custo divergem hoje, e
-- unificá-las é decisão de produto (auditoria de 2026-09-28, seção 2).
create or replace function public.absorver_itens(p_manter uuid, p_absorvidos uuid[])
returns void
language plpgsql set search_path = public as $$
begin
  update movimentos_estoque set item_id = p_manter where item_id = any(p_absorvidos);
  update venda_itens        set item_id = p_manter where item_id = any(p_absorvidos);
  update codigos_barras     set item_id = p_manter where item_id = any(p_absorvidos);

  -- A PK aqui é o par (item, código), então reatribuir por update pode
  -- colidir quando as duas linhas já têm o mesmo código: copia o que falta
  -- e apaga o resto.
  insert into codigos_identificacao (item_id, codigo)
    select p_manter, codigo from codigos_identificacao where item_id = any(p_absorvidos)
    on conflict do nothing;
  delete from codigos_identificacao where item_id = any(p_absorvidos);

  -- Operação do assistente que tocou peça absorvida perde o desfazer: as
  -- unidades agora moram noutra linha, e desfazer edição, exclusão ou custo
  -- aplicaria na sobrevivente os valores da peça que sumiu. O log fica,
  -- apontando para quem ficou, porque o histórico continua valendo.
  update operacoes_assistente set reversivel = false
   where id in (select operacao_id from operacoes_assistente_itens where item_id = any(p_absorvidos));
  update operacoes_assistente_itens set item_id = p_manter where item_id = any(p_absorvidos);

  delete from itens_estoque where id = any(p_absorvidos);
end $$;

-- Só as RPCs (security definer) chamam: exposto, viraria um jeito de apagar
-- peça sem regra nenhuma.
revoke execute on function public.absorver_itens(uuid, uuid[]) from public, anon, authenticated;


-- Última definição: 20260909120100_codigos_identificacao_fusao_distribuicao.sql.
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

    perform public.absorver_itens(v_manter, array_remove(v_grupo.ids, v_manter));

    update itens_estoque
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now(), ativo = true
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;


-- Última definição: 20260909120200_editar_item_funde_conflito_ativo.sql.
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

    perform public.absorver_itens(p_item_id, array[v_conflito]);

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


-- Última definição: 20260909120000_codigos_identificacao.sql. O parâmetro novo
-- vai por último e com default: entre o db push e o deploy, o app antigo segue
-- chamando com os três parâmetros nomeados de antes. Parâmetro novo cria outra
-- assinatura, por isso o drop antes (senão as duas ficariam ambíguas).
drop function public.importar_nota(uuid, jsonb, text);

create function public.importar_nota(
  p_marca_id       uuid,
  p_linhas         jsonb,
  p_nf_chave       text,
  p_cnpj_emitente  text default null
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
  v_modelo    text;
  v_chave     text;
  v_item_id   uuid;
  v_saldo     integer;
  v_total     integer := 0;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if jsonb_array_length(p_linhas) = 0 then raise exception 'nota sem linhas'; end if;

  -- Nota tocada por uma importacao de antes deste carimbo por linha existir:
  -- bloqueio total, como sempre foi.
  if p_nf_chave is not null and exists (
    select 1 from movimentos_estoque
     where nf_chave = p_nf_chave and nf_linha_chave is null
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
    v_modelo  := nullif(v_linha->>'modelo', '');
    v_chave   := nullif(v_linha->>'chave', '');

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_preco <= 0 then raise exception 'preco invalido: %', v_preco; end if;

    if p_nf_chave is not null and v_chave is not null and exists (
      select 1 from movimentos_estoque
       where nf_chave = p_nf_chave and nf_linha_chave = v_chave
    ) then
      raise exception 'linha ja importada: %', v_chave;
    end if;

    select id into v_item_id
      from itens_estoque
     where marca_id = p_marca_id
       and tipo_id = v_tipo_id
       and tamanho is not distinct from v_tamanho
       and preco_venda = v_preco;

    if v_item_id is null then
      insert into itens_estoque (marca_id, tipo_id, tamanho, pendente_tamanho, preco_venda, modelo)
      values (p_marca_id, v_tipo_id, v_tamanho, v_tamanho is null, v_preco, v_modelo)
      returning id into v_item_id;
    else
      update itens_estoque
         set ativo = true, modelo = coalesce(modelo, v_modelo)
       where id = v_item_id;
    end if;

    update itens_estoque
       set saldo = saldo + v_qtd,
           custo_medio = public.calcular_custo_medio(custo_medio, saldo, v_custo, v_qtd),
           atualizado_em = now()
     where id = v_item_id
     returning saldo into v_saldo;

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave, nf_linha_chave)
    values
      (v_item_id, 'entrada_nf', v_qtd, v_saldo, v_usuario, v_origem, p_nf_chave, v_chave);

    insert into codigos_barras (codigo, item_id, origem)
    select valor #>> '{}', v_item_id, 'nota_xml'
      from jsonb_array_elements(coalesce(v_linha->'codigos_barras', '[]'::jsonb)) as valor
    on conflict (codigo) do update
      set item_id = excluded.item_id,
          origem  = excluded.origem;

    insert into codigos_identificacao (item_id, codigo)
    select v_item_id, valor #>> '{}'
      from jsonb_array_elements(coalesce(v_linha->'codigos_identificacao', '[]'::jsonb)) as valor
    on conflict do nothing;

    v_total := v_total + 1;
  end loop;

  -- O vínculo CNPJ → marca entra na mesma transação da nota: fora dela, uma
  -- falha no update deixava a nota importada e a próxima do mesmo emitente sem
  -- reconhecer a marca, sem aviso. Só vincula CNPJ livre — o mesmo emitente pode
  -- vender mais de uma marca, e com o índice único tomar o CNPJ da outra
  -- derrubaria a nota inteira. Vazio não é CNPJ: gravado, prenderia a marca.
  if nullif(p_cnpj_emitente, '') is not null then
    update marcas set cnpj_emitente = p_cnpj_emitente
     where id = p_marca_id and cnpj_emitente is null
       and not exists (select 1 from marcas where cnpj_emitente = p_cnpj_emitente);
  end if;

  return v_total;
end $$;

revoke execute on function public.importar_nota(uuid, jsonb, text, text) from public, anon;
grant  execute on function public.importar_nota(uuid, jsonb, text, text) to authenticated, service_role;
