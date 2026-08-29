-- editar_item_estoque tinha o mesmo ponto cego que a Task 4 corrigiu em
-- entrada_manual_item/importar_nota/distribuir_tamanhos: colidir com uma
-- linha ja excluida (ativo = false, mesma marca+tipo+tamanho+preco) travava
-- num unique_violation sem saida -- a linha excluida nao aparece em lugar
-- nenhum da interface pra ser editada ou reativada. Diferente das outras 3
-- funcoes (que so precisam reativar a linha encontrada), aqui a peca sendo
-- editada e uma linha DIFERENTE da linha excluida -- entao a correcao e
-- absorver a linha excluida na peca sendo editada: move o historico dela
-- (movimentos_estoque, venda_itens, codigos_barras) e apaga a linha vazia.
-- Sem risco de perder saldo: excluir_item_estoque sempre zera o saldo antes
-- de marcar ativo = false, entao a linha absorvida nunca tem saldo pra
-- somar -- so historico pra realocar. Mesmo padrao ja usado e testado por
-- fundir_itens_duplicados (20260828120000_codigos_barras.sql).
create or replace function public.editar_item_estoque(
  p_item_id   uuid,
  p_marca_id  uuid,
  p_tipo_id   uuid,
  p_tamanho   text,
  p_preco     numeric
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuario   uuid := auth.uid();
  v_linhas    integer;
  v_conflito  uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_preco <= 0 then raise exception 'preco invalido'; end if;

  select id into v_conflito
    from itens_estoque
   where marca_id = p_marca_id
     and tipo_id = p_tipo_id
     and tamanho is not distinct from p_tamanho
     and preco_venda = p_preco
     and id <> p_item_id
     and not ativo;

  if v_conflito is not null then
    update movimentos_estoque set item_id = p_item_id where item_id = v_conflito;
    update venda_itens set item_id = p_item_id where item_id = v_conflito;
    update codigos_barras set item_id = p_item_id where item_id = v_conflito;
    delete from itens_estoque where id = v_conflito;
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

-- fundir_itens_duplicados (mesma classe de bug, achado B da revisao final):
-- a linha sobrevivente eleita e sempre a mais antiga (`ids[1]`), sem
-- considerar `ativo`. Se a sobrevivente eleita for uma linha ja excluida, o
-- saldo somado das duplicatas fica preso numa linha inativa, invisivel na
-- listagem. Fix: a linha sobrevivente sempre sai ativa depois da fusao --
-- correto tanto pro caso novo quanto pro caso normal (fundir duas linhas
-- ativas ja deixava a sobrevivente ativa; isso so formaliza explicitamente).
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
    update codigos_barras set item_id = v_manter
     where item_id = any(v_grupo.ids) and item_id <> v_manter;

    delete from itens_estoque where id = any(v_grupo.ids) and id <> v_manter;

    update itens_estoque
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now(), ativo = true
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;
