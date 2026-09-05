-- Ate aqui, importar_nota so sabia responder "essa nf_chave ja tem algum
-- movimento?" -- uma resposta binaria que bloqueava a nota inteira. Isso
-- impede lancar so uma parte da nota agora (ex.: pecas acima de R$70, com um
-- calculo de imposto) e voltar depois para o resto (com outro calculo). A
-- granularidade que falta e "qual linha, dentro da nota, ja foi lancada" --
-- por isso movimentos_estoque ganha `nf_linha_chave`, a mesma chave de
-- agrupamento que a tela de conferencia usa (tipo+tamanho+custo).
--
-- Notas importadas ANTES desta coluna existir tem nf_chave preenchido e
-- nf_linha_chave nulo, e continuam bloqueadas por inteiro -- nao ha como
-- saber com seguranca quais linhas exatamente ja entraram, entao o
-- comportamento antigo (bloqueio total) se preserva para elas. So a partir
-- daqui, com toda linha carimbada, a importacao parcial fica segura.
alter table public.movimentos_estoque add column nf_linha_chave text;

-- Trava de banco contra uma mesma linha da mesma nota entrar duas vezes
-- (clique duplo, reenvio) -- além da checagem com mensagem amigável dentro
-- da função, abaixo.
create unique index movimentos_estoque_nf_linha_uidx
  on public.movimentos_estoque (nf_chave, nf_linha_chave)
  where nf_chave is not null and nf_linha_chave is not null;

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

    v_total := v_total + 1;
  end loop;

  return v_total;
end $$;
