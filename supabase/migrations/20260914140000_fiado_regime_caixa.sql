-- Fiado deixa de ser receita no dia da compra e passa a ser receita no dia em
-- que o cliente paga. A peca continua saindo do estoque na hora — o que muda e
-- so o dinheiro.
--
-- O buraco que isso precisa atravessar: `pagamentos_fiado` nao tem `venda_id`.
-- A divida e da PESSOA, nao da compra. Quando a Maria paga R$ 50, nada no
-- schema diz qual compra foi quitada. A regra que preenche essa lacuna e FIFO:
-- paga-se sempre a divida mais antiga primeiro.

-- Aloca cada pagamento contra as dividas do mesmo cliente, por sobreposicao de
-- intervalos: na linha do tempo do cliente, cada divida ocupa a faixa
-- [ini, fim) do total acumulado, e cada pagamento ocupa a faixa equivalente do
-- lado do que ja foi pago. O cruzamento entre uma faixa de divida e uma faixa
-- de pagamento e exatamente quanto aquele pagamento quitou daquela venda.
--
-- Desempate por `id` junto do `criado_em`: duas linhas no mesmo timestamp
-- (importacao, venda offline enviada em lote) tornariam a alocacao instavel
-- entre execucoes, e o relatorio do mes mudaria sozinho a cada refresh.
--
-- Pagamento a maior nao vira receita: o cliente pode pagar mais do que deve
-- (`pagamentos_fiado` so valida valor > 0), e a sobra simplesmente nao acha
-- divida com que se sobrepor. `vw_saldo_cliente` mostra o saldo negativo; aqui
-- a receita para no valor da divida, que e o correto.
create or replace view public.vw_fiado_quitado
with (security_invoker = true) as
with dividas as (
  select vp.venda_id,
         vp.cliente_id,
         sum(vp.valor) over linha - vp.valor as ini,
         sum(vp.valor) over linha            as fim
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where vp.forma  = 'fiado'
     and v.status = 'concluida'   -- estornada sai da fila, como em vw_saldo_cliente
  window linha as (partition by vp.cliente_id order by v.criado_em, vp.id
                   rows between unbounded preceding and current row)
),
pagos as (
  select pf.cliente_id,
         pf.criado_em as pago_em,
         sum(pf.valor) over linha - pf.valor as ini,
         sum(pf.valor) over linha            as fim
    from public.pagamentos_fiado pf
  window linha as (partition by pf.cliente_id order by pf.criado_em, pf.id
                   rows between unbounded preceding and current row)
)
select d.venda_id,
       d.cliente_id,
       p.pago_em,
       least(d.fim, p.fim) - greatest(d.ini, p.ini) as valor
  from dividas d
  join pagos   p on p.cliente_id = d.cliente_id
 where least(d.fim, p.fim) > greatest(d.ini, p.ini);

-- Responde uma vez a pergunta que todo relatorio de receita precisa fazer:
-- desta venda, quanto conta em qual mes? Assim a regra do fiado mora em um
-- lugar so, e cada view de receita vira um join com uma multiplicacao.
--
-- `nullif(total_liquido, 0)` e o que mantem o BRINDE vivo. Desconto de 100%
-- zera o liquido, e sem o nullif a fracao seria divisao por zero — a primeira
-- peca dada de graca derrubaria o relatorio do mes inteiro. Com ele, o null
-- atravessa a divisao, o coalesce devolve 0, e o brinde cai inteiro no seu
-- proprio mes com fracao 1: receita zero (preco menos desconto da zero) e
-- custo contado normalmente, que e a verdade — a loja pagou pela peca e nao
-- recebeu nada por ela.
--
-- Sem filtro de `fracao > 0` de proposito: uma venda 100% fiado precisa da sua
-- linha `no_ato` mesmo valendo zero, porque e ela que carrega a CONTAGEM DE
-- PECAS. Peca nao e dinheiro: ela saiu da loja no dia da compra, paga ou nao,
-- e some do relatorio se esta linha for filtrada.
create or replace view public.vw_venda_competencia
with (security_invoker = true) as
with venda as (
  select v.id, v.criado_em, v.total_liquido, coalesce(f.valor, 0) as fiado
    from public.vendas v
    left join (
      select venda_id, sum(valor) as valor
        from public.venda_pagamentos
       where forma = 'fiado'
       group by venda_id
    ) f on f.venda_id = v.id
   where v.status = 'concluida'
)
select id                                                            as venda_id,
       date_trunc('month', criado_em at time zone 'America/Sao_Paulo') as mes,
       1 - coalesce(fiado / nullif(total_liquido, 0), 0)             as fracao,
       true                                                          as no_ato
  from venda
union all
select q.venda_id,
       date_trunc('month', q.pago_em at time zone 'America/Sao_Paulo'),
       q.valor / nullif(venda.total_liquido, 0),
       false
  from public.vw_fiado_quitado q
  join venda on venda.id = q.venda_id;

-- Receita, desconto e custo passam a ser multiplicados pela fracao do mes.
-- `pecas` NAO e multiplicada: "0,75 peca" nao e numero que alguem leia, e a
-- contagem descreve o que saiu da arara, nao o que entrou na gaveta. Por isso
-- ela sai so das linhas `no_ato`.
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
  sum(vi.quantidade) filter (where c.no_ato and vi.custo_unitario is null)        as pecas_sem_custo
from public.venda_itens vi
join public.vw_venda_competencia c on c.venda_id = vi.venda_id
group by c.mes;

-- Segue a mesma regra porque aparece na MESMA tela que o total do mes: deixar
-- a receita por marca no regime antigo faria a coluna das marcas somar
-- diferente do numero grande logo acima dela.
create or replace view public.vw_receita_marca
with (security_invoker = true) as
select
  c.mes,
  m.id                                                                            as marca_id,
  m.nome                                                                          as marca,
  round(sum((vi.preco_unitario - vi.desconto_unitario) * vi.quantidade * c.fracao), 2) as receita,
  sum(vi.quantidade) filter (where c.no_ato)                                      as pecas
from public.venda_itens vi
join public.vw_venda_competencia c on c.venda_id = vi.venda_id
join public.itens_estoque i on i.id = vi.item_id
join public.marcas m        on m.id = i.marca_id
group by c.mes, m.id, m.nome;

-- `vw_mais_vendidos` fica de fora de proposito: ela responde "o que gira",
-- nao "o que entrou". Ranking de peca que sai da loja nao deve esperar o
-- cliente pagar.

-- Recriada so para corrigir o comentario, que passou a dizer o oposto da
-- verdade. A logica e a mesma: esta view continua sendo sobre CAIXA.
create or replace view public.vw_pagamentos_mes
with (security_invoker = true) as
select mes, forma, origem, no_caixa, sum(valor) as total
from (
  select date_trunc('month', v.criado_em at time zone 'America/Sao_Paulo') as mes,
         vp.forma,
         'venda'::text        as origem,
         (vp.forma <> 'fiado') as no_caixa,
         vp.valor
    from public.venda_pagamentos vp
    join public.vendas v on v.id = vp.venda_id
   where v.status = 'concluida'
  union all
  -- Fiado recebido depois entra no caixa no mes do recebimento. Desde
  -- 2026-09-14 esse tambem e o mes em que ele vira RECEITA (vw_vendas_mes):
  -- ate entao a receita era contada no mes da compra, e o comentario que
  -- ficava aqui dizia isso.
  select date_trunc('month', pf.criado_em at time zone 'America/Sao_Paulo'),
         pf.forma,
         'abate_fiado'::text,
         true,
         pf.valor
    from public.pagamentos_fiado pf
) t
group by mes, forma, origem, no_caixa;

-- Uma venda de graca (desconto de 100%) nao tem forma de pagamento: o total e
-- zero e `venda_pagamentos.valor > 0` recusaria qualquer linha. O schema do
-- fiado ja tinha previsto essa forma por escrito; faltava a RPC deixar passar.
--
-- A checagem saiu do topo, onde era cega ao total, e virou condicional depois
-- do laco dos itens. Era ela que tornava o brinde impossivel de registrar.
--
-- CUIDADO AO MEXER AQUI: a definicao vigente NAO e a de
-- `20260818124528_venda_offline.sql`, que e a que o nome do arquivo sugere.
-- `20260819130000_seguranca_itens_estoque.sql:153` a redefiniu depois, e foi
-- ela que trocou `security invoker` por `security definer` — `itens_estoque`
-- passou a ser so-leitura para `authenticated`, e toda escrita de estoque
-- entra por esta RPC. Recriar como invoker faz o UPDATE do saldo nao achar
-- linha nenhuma, e a venda morre em "item de estoque nao encontrado".
-- Quem barra conta inativa aqui dentro e o trigger `bloquear_conta_inativa`
-- (20260824150000), nao o corpo da funcao.
create or replace function public.registrar_venda(
  p_itens       jsonb,
  p_pagamentos  jsonb,
  p_venda_id    uuid        default null,
  p_criado_em   timestamptz default null,
  p_origem      text        default 'online'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_venda_id   uuid;
  v_usuario    uuid := auth.uid();
  v_item       jsonb;
  v_pag        jsonb;
  v_item_id    uuid;
  v_qtd        integer;
  v_preco      numeric(10,2);
  v_desconto   numeric(10,2);
  v_saldo      integer;
  v_custo      numeric(10,3);
  v_bruto      numeric(10,2) := 0;
  v_desc_tot   numeric(10,2) := 0;
  v_liquido    numeric(10,2);
  v_soma_pag   numeric(10,2) := 0;
  v_n_fiado    integer := 0;
  v_forma      text;
  v_valor      numeric(10,2);
  v_cliente    uuid;
begin
  if v_usuario is null then raise exception 'sem usuario autenticado'; end if;
  if p_origem not in ('online', 'offline') then
    raise exception 'origem invalida: %', p_origem;
  end if;
  if jsonb_array_length(p_itens) = 0 then raise exception 'venda sem itens'; end if;

  -- Idempotencia: o celular gera o id, entao reenviar a mesma venda depois de
  -- uma resposta perdida nao pode gravar duas vezes. Devolve o id e sai.
  if p_venda_id is not null then
    perform 1 from vendas where id = p_venda_id;
    if found then return p_venda_id; end if;
  end if;

  insert into vendas (id, usuario_id, criado_em)
  values (
    coalesce(p_venda_id, gen_random_uuid()),
    v_usuario,
    coalesce(p_criado_em, now())   -- a hora da VENDA, nao a do envio
  )
  returning id into v_venda_id;

  for v_item in select * from jsonb_array_elements(p_itens) loop
    v_item_id  := (v_item->>'item_id')::uuid;
    v_qtd      := (v_item->>'quantidade')::integer;
    v_preco    := (v_item->>'preco_unitario')::numeric;
    v_desconto := coalesce((v_item->>'desconto_unitario')::numeric, 0);

    if v_qtd <= 0 then raise exception 'quantidade invalida: %', v_qtd; end if;
    if v_desconto > v_preco then raise exception 'desconto maior que o preco'; end if;

    update itens_estoque
       set saldo = saldo - v_qtd, atualizado_em = now()
     where id = v_item_id
     returning saldo, custo_medio into v_saldo, v_custo;

    if v_saldo is null then raise exception 'item de estoque nao encontrado: %', v_item_id; end if;

    -- A regra que era CHECK de tabela. No caminho normal barra igual a antes;
    -- na venda offline deixa passar, porque a venda ja aconteceu de verdade e
    -- saldo negativo e a informacao correta: a contagem esta errada.
    if v_saldo < 0 and p_origem = 'online' then
      raise exception 'estoque insuficiente para o item %', v_item_id;
    end if;

    insert into venda_itens
      (venda_id, item_id, quantidade, preco_unitario, desconto_unitario, custo_unitario)
    values
      (v_venda_id, v_item_id, v_qtd, v_preco, v_desconto, v_custo);

    insert into movimentos_estoque
      (item_id, tipo, quantidade, saldo_apos, usuario_id, venda_id, criado_em)
    values
      (v_item_id, 'venda', -v_qtd, v_saldo, v_usuario, v_venda_id, coalesce(p_criado_em, now()));

    v_bruto    := v_bruto + (v_preco * v_qtd);
    v_desc_tot := v_desc_tot + (v_desconto * v_qtd);
  end loop;

  v_liquido := v_bruto - v_desc_tot;

  -- So aqui da para saber se a venda precisa de pagamento. Peca dada de graca
  -- fecha com zero linhas; qualquer outra venda continua exigindo forma.
  if v_liquido > 0 and jsonb_array_length(p_pagamentos) = 0 then
    raise exception 'venda sem forma de pagamento';
  end if;
  if v_liquido = 0 and jsonb_array_length(p_pagamentos) > 0 then
    raise exception 'venda de graca nao tem forma de pagamento';
  end if;

  for v_pag in select * from jsonb_array_elements(p_pagamentos) loop
    v_forma   := v_pag->>'forma';
    v_valor   := (v_pag->>'valor')::numeric;
    v_cliente := nullif(v_pag->>'cliente_id', '')::uuid;

    if v_valor is null or v_valor <= 0 then
      raise exception 'pagamento com valor invalido: %', v_valor;
    end if;
    if v_forma = 'fiado' then
      if v_cliente is null then raise exception 'fiado sem cliente'; end if;
      v_n_fiado := v_n_fiado + 1;
    elsif v_cliente is not null then
      raise exception 'so o fiado tem cliente';
    end if;

    insert into venda_pagamentos (venda_id, forma, valor, cliente_id)
    values (v_venda_id, v_forma, v_valor, v_cliente);

    v_soma_pag := v_soma_pag + v_valor;
  end loop;

  if v_n_fiado > 1 then raise exception 'uma venda so pode ter um fiado'; end if;

  if v_soma_pag <> v_liquido then
    raise exception 'pagamento nao fecha: soma % para um total de %', v_soma_pag, v_liquido;
  end if;

  update vendas
     set total_bruto = v_bruto, desconto_total = v_desc_tot, total_liquido = v_liquido
   where id = v_venda_id;

  return v_venda_id;
end $$;

-- O role anonimo nao tem o que fazer com divida nem com faturamento. Repetido
-- aqui porque `create or replace view` preserva grants, mas as views novas
-- nascem com o select automatico que o Supabase concede ao anon.
revoke select on public.vw_fiado_quitado, public.vw_venda_competencia from anon;
