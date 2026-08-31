-- Peca que nunca vendeu aparecia em "parado" desde o primeiro dia de
-- cadastro, mesmo tendo acabado de entrar na loja. vw_estoque_parado nao
-- expunha data de cadastro, entao nao dava pra distinguir "nunca vendeu
-- porque acabou de chegar" de "nunca vendeu porque ninguem quis" — o filtro
-- em estoqueParado() (actions/relatorios.ts) precisa de criado_em pra fazer
-- essa distincao.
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
       else extract(day from now() - ultima.vendida_em)::integer end as dias_sem_venda,
  -- Colunas novas vao no fim de proposito: CREATE OR REPLACE VIEW so aceita
  -- coluna nova apos as existentes, nunca no meio (desloca a posicao das
  -- colunas ja definidas, e o Postgres recusa isso).
  i.criado_em,
  extract(day from now() - i.criado_em)::integer as dias_desde_cadastro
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

-- "O que repor" perdeu a secao "Acabando ou esgotado": a maioria das pecas
-- da loja tem so 1-3 unidades, entao um limiar de estoque minimo nao
-- distinguia problema real de tamanho normal de lote — virou so ruido.
-- estoque_minimo era a unica coluna de configuracoes ainda com leitor
-- (actions/relatorios.ts, funcao estoqueBaixo, removida junto desta
-- migracao); sem ela, a tabela inteira fica sem nenhum consumidor e sem
-- tela de configuracao pra editar — dado morto, nao configuracao viva.
drop table public.configuracoes;
