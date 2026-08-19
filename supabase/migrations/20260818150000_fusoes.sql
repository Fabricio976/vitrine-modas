-- Mesclar e a cura para uma marca/tipo que escapou como duplicata. As duas
-- funcoes movem o estoque para a sobrevivente, depois colapsam linhas que
-- viraram identicas sob a nova chave: mesma marca, tipo, tamanho e preco e,
-- por definicao, uma linha so.
create or replace function public.fundir_itens_duplicados()
returns integer
language plpgsql security invoker set search_path = public as $$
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
           case when sum(saldo) > 0
                then round(sum(coalesce(custo_medio, 0) * saldo) / sum(saldo), 3)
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
language plpgsql security invoker set search_path = public as $$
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
language plpgsql security invoker set search_path = public as $$
declare v_movidos integer;
begin
  if p_origem = p_destino then raise exception 'origem e destino iguais'; end if;

  -- Os aliases do tipo morto tambem migram, para uma nota que usava a grafia
  -- dele continuar resolvendo -- para a sobrevivente agora.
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

-- Mesma defesa em profundidade das demais RPCs.
revoke execute on function public.fundir_itens_duplicados() from public, anon;
revoke execute on function public.fundir_marcas(uuid, uuid) from public, anon;
revoke execute on function public.fundir_tipos(uuid, uuid) from public, anon;
grant  execute on function public.fundir_itens_duplicados() to authenticated, service_role;
grant  execute on function public.fundir_marcas(uuid, uuid) to authenticated, service_role;
grant  execute on function public.fundir_tipos(uuid, uuid) to authenticated, service_role;
