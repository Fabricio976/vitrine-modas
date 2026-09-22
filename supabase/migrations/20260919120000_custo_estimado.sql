-- Custo estimado para peça que entrou fora de nota.
--
-- A loja cadastra peça direto na arara, sem nota, e essas ficam com custo_medio
-- nulo. A venda delas não entra no lucro apurado — vw_vendas_mes soma lucro só
-- das linhas com custo_unitario preenchido — e o fechamento avisa "N peças sem
-- custo". Estimar o custo pelo preço de etiqueta fecha esse buraco.
--
-- A coluna existe para o número estimado nunca se passar por medido. Sem ela, o
-- aviso do fechamento simplesmente zeraria e o lucro passaria a misturar
-- apurado com deduzido, sem nada na tela dizendo qual é qual.

alter table public.itens_estoque
  add column if not exists custo_estimado boolean not null default false;

comment on column public.itens_estoque.custo_estimado is
  'true quando custo_medio veio da estimativa pelo preço, não de nota fiscal. '
  'Pegajoso de propósito: peça que recebe nota depois continua marcada, porque '
  'a média ponderada ainda carrega a estimativa.';


-- Peças candidatas à estimativa.
--
-- "Fora de nota" é lido do ledger, não deduzido de custo nulo:
-- movimentos_estoque.tipo separa entrada_nf de entrada_manual e
-- inventario_inicial. Peça que começou na arara e depois foi reposta por nota
-- tem custo real da parte que veio da nota, e não aparece aqui — sobrescrever
-- aquilo seria estragar dado bom.
--
-- custo_medio is null continua na cláusula por cima disso, para o caso de você
-- já ter digitado o custo à mão em alguma peça da arara.
create or replace view public.vw_pecas_sem_custo
with (security_invoker = true) as
select
  i.id           as item_id,
  m.nome         as marca,
  t.nome         as tipo,
  i.tamanho,
  i.preco_venda  as preco,
  i.saldo
from public.itens_estoque i
join public.marcas m     on m.id = i.marca_id
join public.tipos_peca t on t.id = i.tipo_id
where i.ativo
  and i.custo_medio is null
  and not exists (
    select 1 from public.movimentos_estoque mv
     where mv.item_id = i.id and mv.tipo = 'entrada_nf'
  );


-- Fechamento precisa separar o que foi medido do que foi deduzido.
--
-- Esta redefinição parte da versão do REGIME DE CAIXA (20260914140000), não da
-- original de relatorios.sql: desde aquela migration a view multiplica tudo por
-- `c.fracao`, para o fiado só virar receita quando o cliente paga. Recriar a
-- view a partir do texto antigo só para acrescentar uma coluna devolveria o
-- relatório ao regime de competência sem nada na tela avisando — foi o que esta
-- migration fez na primeira versão, e os testes de fiado pegaram.
--
-- O join com itens_estoque lê o flag ATUAL da peça, não um instantâneo da
-- venda. É correto na prática porque a peça só vira candidata quando nunca
-- teve entrada_nf: uma peça com custo real de nota jamais recebe estimativa,
-- então o flag nunca passa de false para true depois de uma venda com custo
-- real. Venda anterior à estimativa continua com custo_unitario nulo e cai em
-- pecas_sem_custo, como antes.
--
-- `pecas_custo_estimado` sai das linhas `no_ato` pelo mesmo motivo que `pecas`:
-- é contagem do que saiu da arara, e "0,75 peça" não é número que alguém leia.
create or replace view public.vw_vendas_mes
with (security_invoker = true) as
select
  c.mes,
  round(sum(vi.preco_unitario * vi.quantidade * c.fracao), 2)                     as receita_bruta,
  round(sum(vi.desconto_unitario * vi.quantidade * c.fracao), 2)                  as desconto,
  round(sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade * c.fracao), 2) as receita_liquida,
  round(sum(vi.custo_unitario * vi.quantidade * c.fracao)
    filter (where vi.custo_unitario is not null), 2)                              as custo_conhecido,
  round(
    sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade * c.fracao)
      filter (where vi.custo_unitario is not null)
    - coalesce(sum(vi.custo_unitario * vi.quantidade * c.fracao)
      filter (where vi.custo_unitario is not null), 0), 2)                        as lucro_apurado,
  sum(vi.quantidade) filter (where c.no_ato)                                      as pecas,
  sum(vi.quantidade) filter (where c.no_ato and vi.custo_unitario is null)        as pecas_sem_custo,
  sum(vi.quantidade) filter (
    where c.no_ato and vi.custo_unitario is not null and ie.custo_estimado
  )                                                                               as pecas_custo_estimado
from public.venda_itens vi
join public.vw_venda_competencia c on c.venda_id = vi.venda_id
join public.itens_estoque ie       on ie.id = vi.item_id
group by c.mes;

-- Grant explícito: privilégio default do schema NÃO cobre view para
-- `authenticated` neste projeto — vw_saldo_cliente já devolveu 42501 por causa
-- dessa suposição (ver 20260818133930_fiado_grants.sql).
grant select on public.vw_pecas_sem_custo to authenticated;
revoke select on public.vw_pecas_sem_custo from anon;
