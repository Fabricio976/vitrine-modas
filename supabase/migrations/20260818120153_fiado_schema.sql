-- Fiado: o cliente leva a peca e paga depois, quanto puder, sem data marcada.
--
-- Tres tabelas novas e uma coluna que sai. `vendas.forma_pagamento` era um
-- text unico — nao cabe uma venda paga metade em dinheiro e metade fiado.

create table public.clientes (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null check (length(trim(nome)) > 0),
  telefone    text,
  criado_em   timestamptz not null default now(),
  criado_por  uuid not null references public.profiles(id)
);

-- Sem isto, "Maria" e "maria santos " viram dois cadastros e a divida da mesma
-- pessoa fica rachada em dois lugares — o erro que ja acontecia com marcas.
create unique index clientes_nome_uidx on public.clientes (public.normalizar(nome));
create index clientes_nome_busca_idx on public.clientes (public.normalizar(nome) text_pattern_ops);

-- Uma venda passa a ter N pagamentos. A soma e validada na RPC, nao aqui:
-- um CHECK de tabela nao enxerga as linhas irmas.
create table public.venda_pagamentos (
  id          uuid primary key default gen_random_uuid(),
  venda_id    uuid not null references public.vendas(id) on delete cascade,
  forma       text not null check (forma in ('pix', 'dinheiro', 'cartao', 'fiado')),
  valor       numeric(10,2) not null check (valor > 0),
  cliente_id  uuid references public.clientes(id),
  constraint fiado_tem_dono check (
    (forma =  'fiado' and cliente_id is not null) or
    (forma <> 'fiado' and cliente_id is null)
  )
);

create index venda_pagamentos_venda_idx   on public.venda_pagamentos (venda_id);
create index venda_pagamentos_cliente_idx on public.venda_pagamentos (cliente_id) where cliente_id is not null;

-- O que o cliente pagou depois, abatendo a divida. Nao aceita 'fiado':
-- pagar uma divida com outra divida nao existe.
create table public.pagamentos_fiado (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id),
  valor       numeric(10,2) not null check (valor > 0),
  forma       text not null check (forma in ('pix', 'dinheiro', 'cartao')),
  observacao  text,
  criado_em   timestamptz not null default now(),
  usuario_id  uuid not null references public.profiles(id)
);

create index pagamentos_fiado_cliente_idx on public.pagamentos_fiado (cliente_id);

-- Backfill: cada venda existente vira exatamente um pagamento do valor cheio.
insert into public.venda_pagamentos (venda_id, forma, valor)
select id, forma_pagamento, total_liquido
from public.vendas
where total_liquido > 0;

-- Vendas de total zero (se houver) ficariam sem pagamento nenhum; o CHECK
-- valor > 0 as recusaria. Nao ha o que registrar nelas, entao seguem sem linha.

alter table public.vendas drop column forma_pagamento;

-- RLS: mesmo padrao das demais tabelas — a loja usa uma conta compartilhada,
-- o que a RLS bloqueia aqui e a internet nao autenticada.
alter table public.clientes          enable row level security;
alter table public.venda_pagamentos  enable row level security;
alter table public.pagamentos_fiado  enable row level security;

create policy "autenticado_tudo" on public.clientes         for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.venda_pagamentos for all to authenticated using (true) with check (true);
create policy "autenticado_tudo" on public.pagamentos_fiado for all to authenticated using (true) with check (true);
