-- Código de identificação da peça (o cProd da nota sem o sufixo de tamanho).
-- NÃO é o código de barras: o EAN de `codigos_barras` identifica um tamanho
-- exato e é o que a câmera lê; este identifica o modelo e vale para todos os
-- tamanhos dele. Os dois convivem, em tabelas separadas, e o leitor continua
-- consultando só codigos_barras.
--
-- A PK é o PAR, e não o código sozinho como em codigos_barras, porque aqui as
-- duas direções são reais e medidas na nota da Ondas (40 itens):
--   - uma linha com vários códigos: `Camiseta M R$57,75` recebe Navajo Preto,
--     Navajo Caqui e Green Sing Off White — 9 das 29 linhas daquela nota;
--   - um código em várias linhas: o mesmo modelo nos tamanhos 42 e 44.
-- Guardar isso numa coluna de itens_estoque descartaria 11 dos 40 códigos.
create table public.codigos_identificacao (
  item_id   uuid not null references public.itens_estoque(id),
  codigo    text not null,
  criado_em timestamptz not null default now(),
  primary key (item_id, codigo)
);

create index codigos_identificacao_codigo_idx on public.codigos_identificacao (codigo);

alter table public.codigos_identificacao enable row level security;

create policy "conta_ativa_le" on public.codigos_identificacao
  for select to authenticated using (public.conta_ativa());

-- Sem policy de escrita, mesmo padrão de itens_estoque e codigos_barras: quem
-- grava são as RPCs `security definer`.
grant select on public.codigos_identificacao to authenticated;
grant all privileges on public.codigos_identificacao to service_role;

-- ---------------------------------------------------------------------------
-- importar_nota passa a gravar os códigos. Corpo copiado verbatim da versão
-- vigente (20260905120000_importar_nota_parcial.sql) com um insert a mais,
-- logo depois do insert de codigos_barras.
-- ---------------------------------------------------------------------------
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

  return v_total;
end $$;
