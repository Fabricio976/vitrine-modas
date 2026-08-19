-- Vitrine Modas — schema base do controle de estoque.
--
-- Unidade de estoque = marca + tipo de peca + tamanho + preco.
-- Cor e nome de modelo nao sao rastreados: e assim que a loja opera.

-- Normalizacao insensivel a acento, usada por colunas geradas.
create extension if not exists unaccent;

-- unaccent() e STABLE, e coluna gerada exige IMMUTABLE. Este wrapper fixa o
-- dicionario, o que torna o resultado genuinamente imutavel.
create or replace function public.immutable_unaccent(text)
returns text language sql immutable strict parallel safe as
$$ select public.unaccent('public.unaccent', $1) $$;

create or replace function public.normalizar(txt text)
returns text language sql immutable parallel safe as
$$ select upper(trim(regexp_replace(public.immutable_unaccent(coalesce(txt, '')), '\s+', ' ', 'g'))) $$;

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nome       text not null,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

create table public.marcas (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  nome_normalizado  text generated always as (public.normalizar(nome)) stored,
  cnpj_emitente     text,
  criado_em         timestamptz not null default now()
);
create unique index marcas_nome_norm_uidx on public.marcas (nome_normalizado);
create unique index marcas_cnpj_uidx on public.marcas (cnpj_emitente) where cnpj_emitente is not null;

create table public.tipos_peca (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  nome_normalizado  text generated always as (public.normalizar(nome)) stored,
  aliases           text[] not null default '{}',
  criado_em         timestamptz not null default now()
);
create unique index tipos_peca_nome_norm_uidx on public.tipos_peca (nome_normalizado);
create index tipos_peca_aliases_gidx on public.tipos_peca using gin (aliases);

create table public.itens_estoque (
  id                uuid primary key default gen_random_uuid(),
  marca_id          uuid not null references public.marcas(id),
  tipo_id           uuid not null references public.tipos_peca(id),
  tamanho           text,
  pendente_tamanho  boolean not null default false,
  preco_venda       numeric(10,2) not null check (preco_venda > 0),
  custo_medio       numeric(10,3),
  saldo             integer not null default 0 check (saldo >= 0),
  ativo             boolean not null default true,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);

-- NULLS NOT DISTINCT: sem isso, duas linhas de tamanho pendente da mesma
-- marca/tipo/preco seriam ambas aceitas, partindo um produto so em dois.
create unique index itens_estoque_chave_uidx
  on public.itens_estoque (marca_id, tipo_id, tamanho, preco_venda) nulls not distinct;
create index itens_estoque_busca_idx on public.itens_estoque (marca_id, tamanho) where ativo and saldo > 0;

create table public.vendas (
  id               uuid primary key default gen_random_uuid(),
  criado_em        timestamptz not null default now(),
  usuario_id       uuid not null references public.profiles(id),
  total_bruto      numeric(10,2) not null default 0,
  desconto_total   numeric(10,2) not null default 0,
  total_liquido    numeric(10,2) not null default 0,
  forma_pagamento  text not null check (forma_pagamento in ('pix', 'dinheiro', 'cartao')),
  status           text not null default 'concluida' check (status in ('concluida', 'estornada')),
  estornada_em     timestamptz,
  estornada_por    uuid references public.profiles(id)
);
create index vendas_dia_idx on public.vendas (criado_em desc);

create table public.venda_itens (
  id                 uuid primary key default gen_random_uuid(),
  venda_id           uuid not null references public.vendas(id) on delete cascade,
  item_id            uuid not null references public.itens_estoque(id),
  quantidade         integer not null check (quantidade > 0),
  preco_unitario     numeric(10,2) not null,
  desconto_unitario  numeric(10,2) not null default 0,
  custo_unitario     numeric(10,3)
);
create index venda_itens_venda_idx on public.venda_itens (venda_id);

create table public.movimentos_estoque (
  id                uuid primary key default gen_random_uuid(),
  item_id           uuid not null references public.itens_estoque(id),
  tipo              text not null check (tipo in
                      ('inventario_inicial', 'entrada_nf', 'entrada_manual', 'venda', 'estorno', 'ajuste')),
  quantidade        integer not null check (quantidade <> 0),
  saldo_apos        integer not null,
  usuario_id        uuid not null references public.profiles(id),
  venda_id          uuid references public.vendas(id),
  descricao_origem  text,
  nf_chave          text,
  motivo            text,
  criado_em         timestamptz not null default now()
);
create index movimentos_item_idx on public.movimentos_estoque (item_id, criado_em desc);
create index movimentos_nf_idx on public.movimentos_estoque (nf_chave) where nf_chave is not null;

-- Tabela de linha unica: o truque `id boolean primary key check (id)` torna
-- uma segunda linha impossivel.
create table public.configuracoes (
  id              boolean primary key default true check (id),
  margem_padrao   numeric(6,2) not null default 120,
  arredondamento  text not null default 'centavo_90'
                  check (arredondamento in ('nenhum', 'centavo_90', 'inteiro')),
  atualizado_em   timestamptz not null default now()
);
insert into public.configuracoes (id) values (true);
