-- O saldo do cliente e DERIVADO, nunca guardado. Um contador guardado sairia
-- do lugar na primeira venda fiado estornada — e ninguem descobriria.
create or replace view public.vw_saldo_cliente
with (security_invoker = true) as
select
  c.id,
  c.nome,
  c.telefone,
  coalesce(d.devido, 0)                          as devido,
  coalesce(p.pago, 0)                            as pago,
  coalesce(d.devido, 0) - coalesce(p.pago, 0)    as saldo,
  d.desde
from public.clientes c
left join (
  select vp.cliente_id, sum(vp.valor) as devido, min(v.criado_em) as desde
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where vp.forma = 'fiado'
     and v.status = 'concluida'   -- estornada nao deve nada
   group by vp.cliente_id
) d on d.cliente_id = c.id
left join (
  select cliente_id, sum(valor) as pago
    from public.pagamentos_fiado
   group by cliente_id
) p on p.cliente_id = c.id;

-- Todo pagamento do mes, por forma. Fiado E uma forma de pagamento como as
-- outras e aparece aqui normalmente — o que muda e a coluna `no_caixa`.
--
-- A separacao e uma COLUNA, nao uma linha faltando. Omitir o fiado da view
-- faria ele sumir do relatorio sem ninguem perceber que sumiu; com a coluna,
-- quem le escolhe somar tudo (quanto se vendeu por forma) ou so `no_caixa`
-- (quanto tem na gaveta) — e ve as duas coisas.
create or replace view public.vw_pagamentos_mes
with (security_invoker = true) as
select mes, forma, origem, no_caixa, sum(valor) as total
from (
  -- pago no ato da venda — inclusive o fiado, que e o que ficou devendo
  select date_trunc('month', v.criado_em at time zone 'America/Sao_Paulo') as mes,
         vp.forma,
         'venda'::text        as origem,
         (vp.forma <> 'fiado') as no_caixa,
         vp.valor
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where v.status = 'concluida'
  union all
  -- fiado recebido depois: entra no caixa no mes em que foi recebido, nunca
  -- no mes da venda. Nao e receita nova — a receita ja foi contada la atras.
  select date_trunc('month', pf.criado_em at time zone 'America/Sao_Paulo'),
         pf.forma,
         'abate_fiado'::text,
         true,
         pf.valor
    from public.pagamentos_fiado pf
) t
group by mes, forma, origem, no_caixa;

-- O role anonimo nao tem o que fazer com divida de cliente nem com caixa.
revoke select on public.vw_saldo_cliente, public.vw_pagamentos_mes from anon;
