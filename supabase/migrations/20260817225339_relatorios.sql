alter table public.configuracoes
  add column if not exists estoque_minimo integer not null default 1;

-- Toda view filtra status = 'concluida'. Uma venda estornada tem que sumir do
-- relatorio por inteiro, senao o mes nunca fecha com o caixa.
--
-- `security_invoker = true` em todas: sem isso a view roda com as permissoes do
-- dono e IGNORA a RLS das tabelas de baixo. Como o Supabase concede select
-- automatico para o role anon em objetos novos do schema public, o faturamento
-- da loja ficaria legivel pela chave publica, sem login.
--
-- `at time zone 'America/Sao_Paulo'` em todo date_trunc: criado_em e timestamptz
-- e a sessao roda em UTC, entao uma venda de 31/08 as 22h cairia em setembro.

create or replace view public.vw_vendas_mes
with (security_invoker = true) as
select
  date_trunc('month', v.criado_em at time zone 'America/Sao_Paulo')   as mes,
  sum(vi.preco_unitario * vi.quantidade)                             as receita_bruta,
  sum(vi.desconto_unitario * vi.quantidade)                          as desconto,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade)    as receita_liquida,
  sum(vi.custo_unitario * vi.quantidade)
    filter (where vi.custo_unitario is not null)                     as custo_conhecido,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade)
    filter (where vi.custo_unitario is not null)
    - coalesce(sum(vi.custo_unitario * vi.quantidade)
      filter (where vi.custo_unitario is not null), 0)               as lucro_apurado,
  sum(vi.quantidade)                                                 as pecas,
  sum(vi.quantidade) filter (where vi.custo_unitario is null)        as pecas_sem_custo
from public.venda_itens vi
join public.vendas v on v.id = vi.venda_id
where v.status = 'concluida'
group by 1;

-- O lucro sai so das pecas cujo custo e conhecido, e a receita dentro dessa
-- subtracao fica restrita as mesmas pecas. Misturar receita cheia com custo
-- parcial inflaria o lucro exatamente quando a loja menos pode confiar nele.

create or replace view public.vw_receita_marca
with (security_invoker = true) as
select
  date_trunc('month', v.criado_em at time zone 'America/Sao_Paulo') as mes,
  m.id                                                            as marca_id,
  m.nome                                                          as marca,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade) as receita,
  sum(vi.quantidade)                                              as pecas
from public.venda_itens vi
join public.vendas v        on v.id = vi.venda_id
join public.itens_estoque i on i.id = vi.item_id
join public.marcas m        on m.id = i.marca_id
where v.status = 'concluida'
group by 1, 2, 3;

create or replace view public.vw_mais_vendidos
with (security_invoker = true) as
select
  i.id                                                            as item_id,
  m.nome                                                          as marca,
  t.nome                                                          as tipo,
  i.tamanho,
  i.preco_venda,
  sum(vi.quantidade)                                              as vendidas,
  sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade) as receita
from public.venda_itens vi
join public.vendas v        on v.id = vi.venda_id
join public.itens_estoque i on i.id = vi.item_id
join public.marcas m        on m.id = i.marca_id
join public.tipos_peca t    on t.id = i.tipo_id
where v.status = 'concluida'
  and v.criado_em >= now() - interval '90 days'
group by 1, 2, 3, 4, 5;

create or replace view public.vw_estoque_parado
with (security_invoker = true) as
select
  i.id            as item_id,
  m.nome          as marca,
  t.nome          as tipo,
  i.tamanho,
  i.preco_venda,
  i.saldo,
  ultima.vendida_em,
  case when ultima.vendida_em is null then null
       else extract(day from now() - ultima.vendida_em)::integer end as dias_sem_venda
from public.itens_estoque i
join public.marcas m     on m.id = i.marca_id
join public.tipos_peca t on t.id = i.tipo_id
left join lateral (
  select max(v.criado_em) as vendida_em
    from public.venda_itens vi
    join public.vendas v on v.id = vi.venda_id
   where vi.item_id = i.id and v.status = 'concluida'
) ultima on true
where i.ativo;

-- Sem filtro `saldo > 0` aqui de proposito: uma linha zerada e a coisa mais
-- urgente para repor, e filtra-la na view a tornaria invisivel para o relatorio
-- de "acabando". O relatorio de parado aplica o filtro por conta propria.

-- O role anonimo nao tem o que fazer com relatorio de faturamento.
revoke select on
  public.vw_vendas_mes,
  public.vw_receita_marca,
  public.vw_mais_vendidos,
  public.vw_estoque_parado
from anon;
