-- A tela de venda passou a oferecer tres formas: a vista, cartao e fiado.
-- Pix e dinheiro eram a mesma coisa no balcao (entra na hora, aceita desconto)
-- e so multiplicavam o numero de toques por venda.
--
-- Os dois valores antigos continuam aceitos de proposito: as vendas ja
-- gravadas como 'pix'/'dinheiro' ficam como estao, e um check que os recusasse
-- faria o proprio ALTER falhar ao revalidar o historico.

do $$
declare
  v_nome  text;
  v_achou boolean := false;
begin
  for v_nome in
    select con.conname
      from pg_constraint con
      join pg_class     rel on rel.oid = con.conrelid
      join pg_namespace ns  on ns.oid  = rel.relnamespace
     where ns.nspname   = 'public'
       and rel.relname  = 'venda_pagamentos'
       and con.contype  = 'c'
       and pg_get_constraintdef(con.oid) ilike '%forma%pix%'
  loop
    execute format('alter table public.venda_pagamentos drop constraint %I', v_nome);
    v_achou := true;
  end loop;

  -- Sem isso, um nome de constraint diferente do esperado deixaria o check
  -- antigo de pe e a primeira venda 'avista' quebraria em producao.
  if not v_achou then
    raise exception 'check da coluna forma nao encontrado em venda_pagamentos';
  end if;
end $$;

alter table public.venda_pagamentos
  add constraint venda_pagamentos_forma_check
  check (forma in ('avista', 'cartao', 'fiado', 'pix', 'dinheiro'));

do $$
declare
  v_nome  text;
  v_achou boolean := false;
begin
  for v_nome in
    select con.conname
      from pg_constraint con
      join pg_class     rel on rel.oid = con.conrelid
      join pg_namespace ns  on ns.oid  = rel.relnamespace
     where ns.nspname   = 'public'
       and rel.relname  = 'pagamentos_fiado'
       and con.contype  = 'c'
       and pg_get_constraintdef(con.oid) ilike '%forma%pix%'
  loop
    execute format('alter table public.pagamentos_fiado drop constraint %I', v_nome);
    v_achou := true;
  end loop;

  if not v_achou then
    raise exception 'check da coluna forma nao encontrado em pagamentos_fiado';
  end if;
end $$;

-- Continua sem 'fiado': pagar uma divida com outra divida nao existe.
alter table public.pagamentos_fiado
  add constraint pagamentos_fiado_forma_check
  check (forma in ('avista', 'cartao', 'pix', 'dinheiro'));

-- Mesma funcao de 20260818120710_fiado_rpc.sql; so a lista de formas aceitas
-- muda, para 'avista' poder abater fiado.
create or replace function public.receber_pagamento_fiado(
  p_cliente_id  uuid,
  p_valor       numeric,
  p_forma       text,
  p_observacao  text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_usuario  uuid := auth.uid();
  v_devido   numeric(10,2);
  v_pago     numeric(10,2);
  v_saldo    numeric(10,2);
  v_id       uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'valor invalido: %', p_valor; end if;
  if p_forma not in ('avista', 'cartao', 'pix', 'dinheiro') then
    raise exception 'forma invalida para abater fiado: %', p_forma;
  end if;

  -- `for update` na linha do cliente: dois recebimentos simultaneos nao podem
  -- ambos ler o mesmo saldo e ambos passarem na checagem.
  perform 1 from clientes where id = p_cliente_id for update;
  if not found then raise exception 'cliente nao encontrado: %', p_cliente_id; end if;

  select coalesce(sum(vp.valor), 0) into v_devido
    from venda_pagamentos vp
    join vendas v on v.id = vp.venda_id
   where vp.cliente_id = p_cliente_id
     and vp.forma = 'fiado'
     and v.status = 'concluida';

  select coalesce(sum(valor), 0) into v_pago
    from pagamentos_fiado where cliente_id = p_cliente_id;

  v_saldo := v_devido - v_pago;

  if p_valor > v_saldo then
    raise exception 'pagamento de % maior que a divida de %', p_valor, v_saldo;
  end if;

  insert into pagamentos_fiado (cliente_id, valor, forma, observacao, usuario_id)
  values (p_cliente_id, p_valor, p_forma, nullif(trim(coalesce(p_observacao, '')), ''), v_usuario)
  returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) from public, anon;
grant  execute on function public.receber_pagamento_fiado(uuid, numeric, text, text) to authenticated, service_role;
