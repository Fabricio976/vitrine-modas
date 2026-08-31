-- Vinculo entre o codigo de barras da etiqueta e a linha de estoque.
--
-- A chave primaria e o CODIGO, nao o item: dois SKUs diferentes do fabricante
-- colapsam numa linha so quando marca, tipo, tamanho e preco batem, entao
-- varios codigos apontando para o mesmo item e o caso normal. O inverso — um
-- codigo apontando para duas pecas — e o erro que corromperia venda em
-- silencio, e a PK o proibe no banco em vez de por convencao.
create table public.codigos_barras (
  codigo    text primary key,
  item_id   uuid not null references public.itens_estoque(id),
  -- De onde veio o vinculo. Nota e fonte oficial; 'aprendido' saiu de alguem
  -- com pressa no balcao. Quando um vinculo estiver errado, os dois pedem
  -- conserto diferente.
  origem    text not null check (origem in ('nota_xml', 'aprendido')),
  criado_em timestamptz not null default now()
);

create index codigos_barras_item_idx on public.codigos_barras (item_id);

alter table public.codigos_barras enable row level security;

create policy "conta_ativa_le" on public.codigos_barras
  for select to authenticated using (public.conta_ativa());

-- Sem policy de escrita de proposito: quem grava sao as RPCs `security
-- definer`, mesmo padrao de itens_estoque desde 20260819130000.

-- ---------------------------------------------------------------------------
-- fundir_itens_duplicados precisa reatribuir os codigos junto.
--
-- A funcao reatribui movimentos_estoque e venda_itens e depois APAGA o item
-- absorvido. Com a FK acima, o delete passaria a violar a referencia e juntar
-- duplicados quebraria — regressao real, nao hipotese. Corpo copiado verbatim
-- da versao vigente (20260819130000_seguranca_itens_estoque.sql:303-345) com
-- um update a mais; sem risco de unique_violation porque `codigo` e a chave e
-- um codigo existe uma vez so.
-- ---------------------------------------------------------------------------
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
       set saldo = v_saldo, custo_medio = v_custo, atualizado_em = now()
     where id = v_manter;

    v_fundidos := v_fundidos + array_length(v_grupo.ids, 1) - 1;
  end loop;

  return v_fundidos;
end $$;

revoke execute on function public.fundir_itens_duplicados() from public, anon;
