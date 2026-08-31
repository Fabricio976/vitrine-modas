-- Guarda o nome de modelo da peça (ex.: "SILK LOWKEY"), lido da nota, para
-- exibição em /estoque e no Vender — hoje essas telas só mostram o tipo
-- genérico ("Camiseta"), então duas camisetas de modelos diferentes ficam
-- indistinguíveis na interface mesmo quando o estoque já as trata como linhas
-- separadas (ou até como a mesma linha, quando preço e tamanho coincidem).
--
-- NÃO faz parte de itens_estoque_chave_uidx: é só um rótulo por cima da
-- unidade de estoque já decidida (marca+tipo+tamanho+preço), nunca uma nova
-- dimensão de agrupamento. Nunca guarda tipo nem tamanho dentro do texto —
-- ambos já têm suas próprias colunas e são compostos com `modelo` na hora de
-- exibir, então editar o tipo ou o tamanho da peça depois não deixa este
-- texto desatualizado.
alter table public.itens_estoque add column modelo text;

-- Só importar_nota preenche `modelo` (entrada_manual_item e
-- distribuir_tamanhos continuam de fora — linhas que eles criam mantêm
-- modelo nulo, e a interface cai para mostrar só o tipo). Quando a linha já
-- existe, o preenchimento é feito com coalesce: enriquece uma linha que
-- ainda não tinha modelo (ex.: criada por entrada manual), mas nunca
-- sobrescreve um modelo já gravado por uma nota anterior.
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
    v_modelo  := nullif(v_linha->>'modelo', '');

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_preco <= 0 then raise exception 'preco invalido: %', v_preco; end if;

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
      (item_id, tipo, quantidade, saldo_apos, usuario_id, descricao_origem, nf_chave)
    values
      (v_item_id, 'entrada_nf', v_qtd, v_saldo, v_usuario, v_origem, p_nf_chave);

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
